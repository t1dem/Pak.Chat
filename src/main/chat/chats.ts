import type { Arrangement,
  AppEvent, ChatSummary, ChatView, Draft, FileRef, Message, ModelChoice, Provider, QueuedMessage,
} from '@shared/types'
import { chatId as chatIdPattern, draftSchema, messageText, providerNames } from '@shared/types'
import { z } from 'zod'
import { addStep, type Agent, type AgentEvent, type AgentInput, type AgentOptions, type Disk, type Start } from '../agents/agent'
import type { Files } from '../files'
import { log, logEmptyAnswer } from '../log'
import { createChunker, type Chunker } from './chunker'
import { explainError } from './errors'
import { describeMessage, describeMissed } from './handoff'
import { promptFor } from './prompt'
import type { Store, StoredMessage } from './store'
import { provisionalTitle, readTitle, titleRequest, titleSystemPrompt } from './titles'
import { linkPhotos } from './photos'
import type { FoundChat, ToolsServer } from './tools-server'

/** How often a growing answer is sent to the window, and how often it is saved. */
const showInterval = 100
const saveInterval = 1500
/** An unused conversation gives its memory back after this time. It continues from its saved copy, half a second later. */
const idleTime = 2 * 60_000
/** How long a program may take to stop or to pick up a message before it is restarted. */
const patience = 10_000

type Input = { text: string; files: FileRef[] }

/** A provider's conversation that is open right now. */
type Live = { agent: Agent; provider: Provider; sessionId?: string; idle?: NodeJS.Timeout; hasDisk: boolean; dispose: () => void }

/** An answer that is being written. */
type Run = {
  chatId: string
  message: StoredMessage
  /** What the last text or thought belongs to. */
  block?: string
  chunker: Chunker
  isShown: boolean
  isSaved: boolean
  savedAt: number
  timer: NodeJS.Timeout
  steers: Map<string, QueuedMessage>
  isStopping: boolean
  /** Sent after Stop, while the program was still stopping. */
  next?: Input
  patience?: NodeJS.Timeout
}

const needsDisk = ({ files }: Pick<Input, 'files'>) => files.some((file) => file.kind === 'file')

type Options = {
  store: Store
  files: Files
  tools: ToolsServer
  startAgent: (options: AgentOptions) => Agent
  quickChoice: (choice: ModelChoice) => ModelChoice
  followUp: () => 'steer' | 'queue'
  readsOtherChats: () => boolean
  /** Whether the user has this chat in front of them. */
  isViewing: (chatId: string) => boolean
  emit: (event: AppEvent) => void
  onSignedOut: (provider: Provider) => void
  onRunningChange: () => void
  deleteSession: (provider: Provider, id: string) => Promise<boolean>
  /** Prepares the folders for a chat whose files the model looks into itself. */
  openDisk: (chatId: string) => Disk
  removeDisk: (chatId: string) => void
}

export function createChats(options: Options) {
  const { store, files, emit } = options
  const runs = new Map<string, Run>()
  const lives = new Map<string, Live>()
  const naming = new Set<string>()

  store.stopUnfinished()
  store.holdQueues()

  // What the window sees

  const summary = (chatId: string): ChatSummary | undefined => {
    const chat = store.summary(chatId)
    return chat && { ...chat, running: runs.has(chatId) }
  }

  const list = (): ChatSummary[] => store.chats().map((chat) => ({ ...chat, running: runs.has(chat.id) }))

  /** Puts titles in place of the ids of chats, which say nothing about the subject. */
  const withTitles = (text: string) => text.split(chatIdPattern).map((piece, index) => (index % 2 ? store.chat(piece.toLowerCase())?.title ?? piece : piece)).join('')

  const emitChat = (chatId: string) => {
    const chat = summary(chatId)
    if (chat) emit({ type: 'chat', chat })
  }

  const visibleMessage = (message: StoredMessage, versions: string[]): Message => {
    const run = runs.get(message.chatId)
    const { chatId: _, parentId: __, sessionId: ___, sessionRef: ____, ...shown } = run?.message.id === message.id ? run.message : message
    if (run?.message.id === message.id && run.message.state === 'streaming' && shown.parts.at(-1)?.type === 'text') {
      const text = run.chunker.visibleText
      shown.parts = [...shown.parts.slice(0, -1), ...(text ? [{ type: 'text' as const, text }] : [])]
    }
    return { ...shown, versions }
  }

  const view = (chatId: string): ChatView => {
    const versions = store.versions(chatId)
    return {
      id: chatId,
      choice: store.chat(chatId)?.choice,
      messages: store.activePath(chatId).map((message) => visibleMessage(message, versions.get(message.parentId) ?? [])),
      queue: store.queue(chatId),
      photos: Object.values(photosOf(chatId)),
    }
  }

  const emitView = (chatId: string) => emit({ type: 'view', view: view(chatId) })
  const emitQueue = (chatId: string) => emit({ type: 'queue', chatId, queue: store.queue(chatId) })

  // Photos the model found. It writes their short names, because it makes mistakes in long addresses.

  const photos = new Map<string, Record<string, string>>()
  const photosKey = (chatId: string) => `photos:${chatId}`
  const photosOf = (chatId: string) => {
    const known = photos.get(chatId) ?? store.value(photosKey(chatId), z.record(z.string(), z.string())) ?? {}
    photos.set(chatId, known)
    return known
  }
  const keepPhotos = (chatId: string, urls: string[]) => {
    const known = { ...photosOf(chatId) }
    const names = urls.map((url) => {
      const name = Object.keys(known).find((key) => known[key] === url) ?? crypto.randomUUID().slice(0, 6)
      known[name] = url
      return name
    })
    photos.set(chatId, known)
    store.setValue(photosKey(chatId), known)
    emit({ type: 'photos', chatId, photos: Object.values(known) })
    return names
  }

  /** The latest chats, or those that match, each once. */
  const findChats = (query: string): FoundChat[] => {
    if (!query) return store.chats().slice(0, 30)
    const found = new Map<string, FoundChat>()
    for (const { chatId, title, snippet } of store.search(query)) {
      const known = found.get(chatId)
      found.set(chatId, { id: chatId, title, updated: store.summary(chatId)?.updated ?? 0, snippet: known?.snippet ?? snippet })
    }
    return [...found.values()]
  }

  // Provider conversations

  const close = (chatId: string) => {
    const live = lives.get(chatId)
    if (!live) return
    lives.delete(chatId)
    clearTimeout(live.idle)
    live.agent.close()
    live.dispose()
  }

  /** Finds the closest answer whose conversation can go on, and how much of the path it covers. */
  const findStart = (path: StoredMessage[], provider: Provider): { start: Start; seen: number } => {
    for (const [index, message] of [...path.entries()].reverse()) {
      if (!message.sessionId || message.choice?.provider !== provider) continue
      if (store.sessionHead(message.sessionId) === message.id) {
        return { start: { kind: 'resume', sessionId: message.sessionId }, seen: index + 1 }
      }
      if (message.sessionRef) {
        return { start: { kind: 'fork', sessionId: message.sessionId, ref: message.sessionRef }, seen: index + 1 }
      }
    }
    return { start: { kind: 'fresh' }, seen: 0 }
  }

  const open = async (run: Run, choice: ModelChoice, start: Start): Promise<Live | undefined> => {
    const { chatId } = run
    const current = lives.get(chatId)
    const hasDisk = store.activePath(chatId).some(needsDisk)
    if (
      current && current.hasDisk === hasDisk && start.kind === 'resume' && current.sessionId === start.sessionId &&
      current.provider === choice.provider && current.agent.accepts(choice)
    ) return current
    close(chatId)
    const { url, dispose } = await options.tools.register({
      files, readsOthers: options.readsOtherChats,
      keepPhotos: (urls) => keepPhotos(chatId, urls),
      messages: (id = chatId) => (store.chat(id) ? store.activePath(id).map((message, index) => ({ ...message, number: index + 1 })) : undefined),
      findChats: (query) => findChats(query).filter(({ id }) => id !== chatId),
    })
    // The user may have stopped this answer and started another one.
    if (runs.get(chatId) !== run || run.isStopping) return dispose()
    let live: Live | undefined
    try {
      const disk = hasDisk ? options.openDisk(chatId) : undefined
      const agent = options.startAgent({
        choice, start, systemPrompt: promptFor(disk?.work), toolsUrl: url, disk,
        // A closed program may still print something.
        onEvent: (event) => live && lives.get(chatId) === live && handle(chatId, live, event),
      })
      live = { agent, provider: choice.provider, hasDisk, dispose }
    } catch (error) {
      dispose()
      throw error
    }
    lives.set(chatId, live)
    return live
  }

  const encode = async (id: string, text: string, attached: FileRef[]): Promise<AgentInput> => {
    const [texts, images] = await Promise.all([
      Promise.all(attached.map(async (file) => ({ name: file.name, text: await files.text(file), path: files.diskPath(file) }))),
      Promise.all(attached.map((file) => files.images(file))),
    ])
    return { id, text: describeMessage(text, texts), images: images.flat() }
  }

  /** Sends the message that the run answers, together with what the model missed. */
  const begin = async (run: Run, fromStart = false) => {
    const { choice, parentId } = run.message
    if (!choice || !parentId) return
    const path = store.pathTo(parentId)
    const user = path.at(-1)
    if (!user) return
    const before = path.slice(0, -1)
    const { start, seen }: ReturnType<typeof findStart> = fromStart
      ? { start: { kind: 'fresh' }, seen: 0 }
      : findStart(before, choice.provider)
    try {
      const missed = before.map((message, index) => ({ ...message, number: index + 1 })).slice(seen)
      const input = await encode(user.id, user.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''), user.files)
      if (runs.get(run.chatId) !== run || run.isStopping) return settle(run, 'stopped')
      const live = await open(run, choice, start)
      if (!live) return settle(run, 'stopped')
      clearTimeout(live.idle)
      // Until the turn ends properly, this conversation can only be continued from an earlier point.
      if (live.sessionId) store.setSession(live.sessionId, live.provider, run.chatId, null)
      const context = describeMissed(missed, before.flatMap((message) => message.files))
      live.agent.send({ ...input, text: [context, input.text].filter(Boolean).join('\n\n') }, choice)
    } catch (error) {
      settle(run, 'failed', describeError(choice.provider, error instanceof Error ? error.message : ''))
    }
  }

  const describeError = (provider: Provider, error: string) => {
    log(`${providerNames[provider]} couldn’t answer. ${error || 'It gave no reason.'}`)
    const { text, isSignedOut } = explainError(provider, error)
    if (isSignedOut) options.onSignedOut(provider)
    return text
  }

  // Answers

  const startRun = (chatId: string, userId: string) => {
    const choice = store.chat(chatId)?.choice
    if (!choice) throw new Error('Choose a model first')
    const id = store.insertMessage(chatId, { parentId: userId, role: 'assistant', state: 'streaming', parts: [], choice })
    const message = store.message(id)
    if (!message) return
    const run: Run = {
      chatId, message, chunker: createChunker(), isShown: true, isSaved: true, savedAt: Date.now(),
      timer: setInterval(() => tick(run), showInterval), steers: new Map(), isStopping: false,
    }
    runs.set(chatId, run)
    store.touch(chatId)
    emitChat(chatId)
    emitView(chatId)
    options.onRunningChange()
    void begin(run)
  }

  const tick = (run: Run) => {
    const now = Date.now()
    if (run.chunker.check(now)) run.isShown = false
    if (!run.isShown) show(run)
    if (!run.isSaved && now - run.savedAt >= saveInterval) save(run)
  }

  const show = (run: Run) => {
    run.isShown = true
    const versions = store.versions(run.chatId).get(run.message.parentId) ?? []
    emit({ type: 'message', chatId: run.chatId, message: visibleMessage(run.message, versions) })
  }

  const save = (run: Run) => {
    run.isSaved = true
    run.savedAt = Date.now()
    store.updateMessage(run.message)
  }

  const append = (run: Run, type: 'text' | 'thought', block: string, delta: string) => {
    const { parts } = run.message
    const last = parts.at(-1)
    const isSame = run.block === block
    run.block = block
    let added = delta
    if (last?.type === type && (isSame || type === 'text')) {
      if (!isSame) added = `\n\n${delta}`
      run.message.parts = [...parts.slice(0, -1), { type, text: last.text + added }]
    } else {
      run.message.parts = [...parts, { type, text: delta }]
      if (type === 'text') run.chunker = createChunker()
    }
    if (type === 'text') {
      run.chunker.append(added, Date.now())
      const text = run.message.parts.at(-1)
      if (text?.type === 'text' && text.text.includes('(photo:')) {
        const linked = linkPhotos(text.text, photosOf(run.chatId))
        run.message.parts = [...run.message.parts.slice(0, -1), { type, text: linked }]
        run.chunker.replace(linked)
      }
    } else run.isShown = false
    run.isSaved = false
  }

  const handle = (chatId: string, live: Live, event: AgentEvent) => {
    const run = runs.get(chatId)
    switch (event.type) {
      case 'session':
        live.sessionId = event.id
        store.setSession(event.id, live.provider, chatId, null)
        return
      case 'lost':
        close(chatId)
        if (run) void begin(run, true)
        return
      case 'exit':
        close(chatId)
        if (run) settle(run, run.isStopping ? 'stopped' : 'failed', describeError(live.provider, event.error))
        return
    }
    if (!run) return
    switch (event.type) {
      case 'text':
      case 'thought':
        append(run, event.type, event.block, event.delta)
        break
      case 'step':
        run.message.parts = addStep(run.message.parts, event.step)
        run.isShown = false
        run.isSaved = false
        break
      case 'read':
        readSteer(run, live, event.id, event.ref)
        break
      case 'end':
        endTurn(run, live, event)
    }
  }

  const endTurn = (run: Run, live: Live, event: AgentEvent & { type: 'end' }) => {
    if (event.state === 'failed') {
      // The conversation may now end with an error, so the next turn continues from before it.
      close(run.chatId)
      return settle(run, run.isStopping ? 'stopped' : 'failed', describeError(live.provider, event.error))
    }
    run.message.sessionId = live.sessionId
    run.message.sessionRef = event.ref
    if (event.state === 'done' && !messageText(run.message)) logEmptyAnswer(live.provider, run.message.choice?.model ?? 'a model')
    if (live.sessionId) store.setSession(live.sessionId, live.provider, run.chatId, run.message.id)
    if (live.agent.readsLeftovers && run.steers.size && !run.isStopping) {
      // The next answer starts by itself.
      finishMessage(run, 'done')
      emitView(run.chatId)
      run.patience = setTimeout(() => {
        close(run.chatId)
        settle(run, 'done')
      }, patience)
      return
    }
    settle(run, run.isStopping ? 'stopped' : event.state)
  }

  const finishMessage = (run: Run, state: Message['state'], error?: string) => {
    // A step without an end would look as if it was still going on.
    run.message.parts = run.message.parts.map((part) => ('state' in part && part.state === 'running' ? { ...part, state: 'failed' } : part))
    run.message.state = state
    run.message.error = error
    save(run)
  }

  /** Ends the current answer where the model read the message, and starts the next one after it. */
  const readSteer = (run: Run, live: Live, id: string, ref: string | undefined) => {
    const steer = run.steers.get(id)
    if (!steer) return
    clearTimeout(run.patience)
    run.steers.delete(id)
    store.transaction(() => {
      store.dequeue(id)
      let parentId: string | undefined = run.message.id
      if (run.message.state === 'streaming') {
        if (run.message.parts.length) {
          run.message.sessionId = live.sessionId
          run.message.sessionRef = ref
          finishMessage(run, 'done')
        } else {
          store.deleteMessage(run.message)
          parentId = run.message.parentId
        }
      }
      if (live.sessionId) store.setSession(live.sessionId, live.provider, run.chatId, null)
      const userId = store.insertMessage(run.chatId, {
        parentId, role: 'user', parts: [{ type: 'text', text: steer.text }], files: steer.files,
      })
      const answerId = store.insertMessage(run.chatId, {
        parentId: userId, role: 'assistant', state: 'streaming', parts: [], choice: run.message.choice,
      })
      run.message = store.message(answerId) ?? run.message
    })
    run.block = undefined
    run.chunker = createChunker()
    emitView(run.chatId)
  }

  /** Ends the run. What happens to the waiting messages depends on how it ended. */
  const settle = (run: Run, state: 'done' | 'stopped' | 'failed', error?: string) => {
    const { chatId } = run
    if (runs.get(chatId) !== run) return
    runs.delete(chatId)
    clearInterval(run.timer)
    clearTimeout(run.patience)
    if (run.message.state === 'streaming') finishMessage(run, state, state === 'failed' ? error : undefined)
    for (const id of run.steers.keys()) store.setQueueMode(id, 'queue')
    store.holdQueue(chatId, state !== 'done')
    store.touch(chatId)
    if (!options.isViewing(chatId)) store.setUnread(chatId, true)

    const live = lives.get(chatId)
    if (live) live.idle = setTimeout(() => close(chatId), idleTime)
    // Each open conversation can take hundreds of megabytes, so only the latest one stays ready.
    for (const other of lives.keys()) if (other !== chatId && !runs.has(other)) close(other)
    options.onRunningChange()

    const next = run.next ?? (state === 'done' ? takeNext(chatId) : undefined)
    if (next) return post(chatId, next, run.message.id)
    emitChat(chatId)
    emitView(chatId)
    if (state === 'done') void nameChat(chatId)
  }

  const takeNext = (chatId: string): Input | undefined => {
    const item = store.queue(chatId).items[0]
    if (item) store.dequeue(item.id)
    return item
  }

  /** Adds a message after the given one and starts the answer. */
  const post = (chatId: string, input: Input, parentId = store.activePath(chatId).at(-1)?.id) => {
    store.holdQueue(chatId, false)
    const id = store.insertMessage(chatId, {
      parentId, role: 'user', parts: [{ type: 'text', text: input.text }], files: input.files,
    })
    startRun(chatId, id)
    void nameChat(chatId)
  }

  /** A model that began without a terminal can't look into a file that comes later. */
  const canSteer = (chatId: string, input: Input) => !needsDisk(input) || lives.get(chatId)?.hasDisk === true

  const steer = async (run: Run, item: QueuedMessage) => {
    run.steers.set(item.id, item)
    const input = await encode(item.id, item.text, item.files)
    // The answer may have ended while the files were being read.
    if (runs.get(run.chatId) === run && run.steers.has(item.id)) lives.get(run.chatId)?.agent.steer(input)
  }

  /** Asks the provider's fastest model for a name until the subject of the chat is clear. */
  const nameChat = async (chatId: string) => {
    const chat = store.chat(chatId)
    if (!chat?.choice || chat.titled || naming.has(chatId)) return
    naming.add(chatId)
    const reply = await ask(options.quickChoice(chat.choice), titleSystemPrompt, withTitles(titleRequest(store.activePath(chatId))))
    naming.delete(chatId)
    const named = reply && readTitle(reply)
    // The user may have renamed or deleted the chat in the meantime.
    if (!named || store.chat(chatId)?.titled !== false) return
    store.setTitle(chatId, named.title, named.isClear)
    emitChat(chatId)
  }

  const ask = (choice: ModelChoice, prompt: string, text: string) =>
    new Promise<string | undefined>((resolve) => {
      let reply = ''
      const finish = (result?: string) => {
        clearTimeout(timeout)
        agent?.close()
        agent = undefined
        resolve(result)
      }
      const timeout = setTimeout(finish, 60_000)
      let agent: Agent | undefined
      try {
        agent = options.startAgent({
          choice, start: { kind: 'fresh' }, systemPrompt: prompt,
          onEvent(event) {
            if (event.type === 'text') reply += event.delta
            else if (event.type === 'end') finish(event.state === 'done' ? reply : undefined)
            else if (event.type === 'exit') finish()
          },
        })
        agent.send({ id: crypto.randomUUID(), text, images: [] }, choice)
      } catch {
        finish()
      }
    })

  const removeSessions = async () => {
    for (const { id, provider } of store.orphanSessions()) {
      if (await options.deleteSession(provider, id)) store.forgetSession(id)
    }
  }
  void removeSessions()

  /** Nothing in a chat's history can change while an answer is being written into it. */
  const idleMessage = (id: string) => {
    const message = store.message(id)
    if (message && !runs.has(message.chatId)) return message
  }

  const queued = (chatId: string, id: string) => store.queue(chatId).items.find((item) => item.id === id)

  const chats = {
    list,
    view,
    search: store.search,
    hasRuns: () => runs.size > 0,

    markRead(chatId: string) {
      if (!store.summary(chatId)?.unread) return
      store.setUnread(chatId, false)
      emitChat(chatId)
    },

    /** Returns the chat the message went to, which is a new one if none was given. */
    send(input: Input & { chatId?: string; choice: ModelChoice; isOpposite?: boolean }) {
      const chatId = input.chatId ?? store.createChat(provisionalTitle(withTitles(input.text) || (input.files[0]?.name ?? 'New chat')))
      store.setChoice(chatId, input.choice)
      store.setValue('lastChoice', input.choice)
      store.setArchived(chatId, false)
      if (input.chatId) store.setDraft(chatId, undefined)
      else store.setValue('newDraft', undefined)

      const run = runs.get(chatId)
      if (!run) post(chatId, input)
      else if (run.isStopping && !run.next) run.next = input
      else {
        const isSteer = (options.followUp() === 'steer') !== (input.isOpposite ?? false)
        const item = store.enqueue(chatId, { text: input.text, files: input.files, mode: isSteer && !run.isStopping && canSteer(chatId, input) ? 'steer' : 'queue' })
        if (item.mode === 'steer') void steer(run, item)
        emitQueue(chatId)
      }
      return chatId
    },

    stop(chatId: string) {
      const run = runs.get(chatId)
      if (!run || run.isStopping) return
      run.isStopping = true
      const live = lives.get(chatId)
      // It would go on with the messages it already has, so its program has to end.
      if (!live?.sessionId || (live.agent.readsLeftovers && run.steers.size)) {
        close(chatId)
        return settle(run, 'stopped')
      }
      live.agent.interrupt()
      run.patience = setTimeout(() => {
        close(chatId)
        settle(run, 'stopped')
      }, patience)
    },

    /** Writes another answer to the same message. The current answer stays as a version. */
    retry(messageId: string, choice: ModelChoice) {
      const message = idleMessage(messageId)
      if (!message) return
      const userId = message.role === 'user' ? message.id : message.parentId
      if (!userId) return
      store.setChoice(message.chatId, choice)
      // An answer without any content is not worth keeping as a version.
      if (message.role === 'assistant' && !message.parts.length && !store.hasReplies(message.id)) store.deleteMessage(message)
      startRun(message.chatId, userId)
    },

    /** Sends a changed message in place of the original, which stays as a version. */
    edit(messageId: string, input: Input, choice: ModelChoice) {
      const message = idleMessage(messageId)
      if (!message) return
      store.setChoice(message.chatId, choice)
      const id = store.insertMessage(message.chatId, {
        parentId: message.parentId, role: 'user', parts: [{ type: 'text', text: input.text }], files: input.files,
      })
      startRun(message.chatId, id)
    },

    /** Shows a message and everything that belongs to its version of the chat. */
    activate(messageId: string) {
      const message = idleMessage(messageId)
      if (!message) return
      store.activate(messageId)
      emitView(message.chatId)
    },

    branch(messageId: string) {
      const message = store.message(messageId)
      const chat = message && store.chat(message.chatId)
      if (!chat) return
      const chatId = store.transaction(() => {
        const created = store.createChat(chat.title, { choice: chat.choice, titled: true, isBranch: true })
        let parentId: string | undefined
        for (const { id: _, ...item } of store.pathTo(messageId)) {
          parentId = store.insertMessage(created, { ...item, state: item.state === 'streaming' ? 'stopped' : item.state, parentId })
        }
        return created
      })
      // A provider's copy of the conversation still uses the names.
      store.setValue(photosKey(chatId), photosOf(message.chatId))
      emitChat(chatId)
      return chatId
    },

    // Waiting messages

    resume(chatId: string) {
      if (runs.has(chatId)) return
      const next = takeNext(chatId)
      if (next) post(chatId, next)
    },
    sendNow(chatId: string, id: string) {
      const item = queued(chatId, id)
      if (!item || item.mode === 'steer') return
      const run = runs.get(chatId)
      if (!run) {
        store.dequeue(id)
        return post(chatId, item)
      }
      if (run.isStopping) return
      if (!canSteer(chatId, item)) {
        store.dequeue(id)
        run.next = item
        emitQueue(chatId)
        return chats.stop(chatId)
      }
      store.setQueueMode(id, 'steer')
      void steer(run, { ...item, mode: 'steer' })
      emitQueue(chatId)
    },
    /** Takes a waiting message back. One that the model already has can't be taken back. */
    unqueue(chatId: string, id: string) {
      const item = queued(chatId, id)
      if (!item || item.mode === 'steer') return
      store.dequeue(id)
      emitQueue(chatId)
      return item
    },

    // The list

    rename(chatId: string, title: string) {
      store.setTitle(chatId, title, true)
      emitChat(chatId)
    },
    setPinned(chatId: string, pinned: boolean) {
      store.setPinned(chatId, pinned)
      emitChat(chatId)
    },
    arrange(arrangement: Arrangement) {
      store.arrange(arrangement)
      emit({ type: 'chats', chats: list() })
    },
    setArchived(chatId: string, archived: boolean) {
      store.setArchived(chatId, archived)
      emitChat(chatId)
    },
    delete(chatId: string) {
      const run = runs.get(chatId)
      close(chatId)
      if (run) {
        runs.delete(chatId)
        clearInterval(run.timer)
        clearTimeout(run.patience)
        options.onRunningChange()
      }
      store.deleteChat(chatId)
      store.setValue(photosKey(chatId), undefined)
      photos.delete(chatId)
      options.removeDisk(chatId)
      emit({ type: 'chatRemoved', id: chatId })
      void removeSessions()
    },

    draft: (chatId: string | undefined) => (chatId ? store.draft(chatId) : store.value('newDraft', draftSchema)),
    setDraft(chatId: string | undefined, draft: Draft | undefined) {
      if (chatId) store.setDraft(chatId, draft)
      else store.setValue('newDraft', draft)
    },

    /** Ends everything that uses a provider, before its sign-in goes away. */
    closeProvider(provider: Provider) {
      for (const [chatId, live] of lives) {
        if (live.provider !== provider) continue
        const run = runs.get(chatId)
        close(chatId)
        if (run) settle(run, 'stopped')
      }
    },

    /** Saves unfinished answers and ends all programs. */
    shutdown() {
      for (const run of runs.values()) {
        clearInterval(run.timer)
        clearTimeout(run.patience)
        if (run.message.state === 'streaming') finishMessage(run, 'stopped')
      }
      runs.clear()
      for (const chatId of lives.keys()) close(chatId)
    },
  }
  return chats
}

export type Chats = ReturnType<typeof createChats>
