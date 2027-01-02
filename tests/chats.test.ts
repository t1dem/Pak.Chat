import type { AppEvent, FileRef, ModelChoice } from '@shared/types'
import { messageText } from '@shared/types'
import { beforeEach, expect, test, vi } from 'vitest'
import type { AgentInput, AgentOptions } from '../src/main/agents/agent'
import { createChats } from '../src/main/chat/chats'
import { createStore } from '../src/main/chat/store'
import { openDatabase } from '../src/main/db'
import type { ChatSource } from '../src/main/chat/tools-server'
import type { Files } from '../src/main/files'

const claude: ModelChoice = { provider: 'claude', model: 'sonnet', effort: 'medium' }
const chatgpt: ModelChoice = { provider: 'chatgpt', model: 'gpt', effort: 'medium' }

/** A provider whose conversations are driven by the test. */
function setup() {
  const store = createStore(openDatabase(':memory:'))
  const agents: { options: AgentOptions; sent: AgentInput[]; steered: AgentInput[]; isClosed: boolean; hasStopped: boolean }[] = []
  const events: AppEvent[] = []
  let followUp: 'steer' | 'queue' = 'steer'
  let sessions = 0
  const sources: ChatSource[] = []
  const files = { text: async () => 'Contents', images: async () => [], diskPath: (file: FileRef) => (file.kind === 'file' ? `/files/${file.id}` : undefined) } satisfies Partial<Files>
  const chats = createChats({
    store,
    files: files as unknown as Files,
    tools: { register: async (source) => (sources.push(source), { url: 'http://tools', dispose() {} }), close: () => undefined as never },
    startAgent(options) {
      const agent = { options, sent: [] as AgentInput[], steered: [] as AgentInput[], isClosed: false, hasStopped: false }
      // Without tools it is the one that names chats, and it stays silent here.
      if (options.toolsUrl) agents.push(agent)
      return {
        send(input) {
          agent.sent.push(input)
          if (!options.toolsUrl || agent.sent.length > 1) return
          const id = options.start.kind === 'resume' ? options.start.sessionId : `s${++sessions}`
          queueMicrotask(() => options.onEvent({ type: 'session', id }))
        },
        steer: (input) => void agent.steered.push(input),
        interrupt: () => void (agent.hasStopped = true),
        close: () => void (agent.isClosed = true),
        accepts: (choice) => choice.model === options.choice.model,
        readsLeftovers: options.choice.provider === 'claude',
      }
    },
    quickChoice: (choice) => choice,
    followUp: () => followUp,
    readsOtherChats: () => true,
    isViewing: () => true,
    emit: (event) => events.push(event),
    onSignedOut() {},
    onRunningChange() {},
    deleteSession: async () => true,
    openDisk: () => ({ files: '/files', programs: '/programs', work: '/work' }),
    removeDisk() {},
  })
  const settled = () => vi.waitFor(() => new Promise((resolve) => setTimeout(resolve, 5)))
  const last = () => {
    const agent = agents.at(-1)
    if (!agent) throw new Error('No agent')
    return agent
  }
  return {
    store, chats, agents, sources, last, settled, events,
    setFollowUp: (value: typeof followUp) => void (followUp = value),
    async ask(text: string, options: { chatId?: string; choice?: ModelChoice; files?: FileRef[] } = {}) {
      const id = chats.send({ text, files: [], choice: claude, ...options })
      await settled()
      return id
    },
    answer(text: string, ref: string) {
      const { onEvent } = last().options
      onEvent({ type: 'text', block: ref, delta: text })
      onEvent({ type: 'end', state: 'done', ref })
    },
    shown: (chatId: string) => chats.view(chatId).messages.map((message) => messageText(message)),
  }
}

let app: ReturnType<typeof setup>
beforeEach(() => {
  app = setup()
})

const messageAt = (chatId: string, index: number) => {
  const message = app.chats.view(chatId).messages[index]
  if (!message) throw new Error('No message')
  return message
}

test('the same model continues its own conversation without the history', async () => {
  const chatId = await app.ask('One')
  app.answer('First', 'r1')
  await app.ask('Two', { chatId })
  expect(app.agents).toHaveLength(1)
  expect(app.last().sent[1]?.text).toBe('Two')
})

test('a retry forks before the old answer, and both versions stay', async () => {
  const chatId = await app.ask('One')
  app.answer('First', 'r1')
  await app.ask('Two', { chatId })
  app.answer('Second', 'r2')
  app.chats.retry(messageAt(chatId, 3).id, claude)
  await app.settled()
  expect(app.last().options.start).toEqual({ kind: 'fork', sessionId: 's1', ref: 'r1' })
  expect(app.last().sent[0]?.text).toBe('Two')
  app.answer('Other', 'r3')
  expect(app.shown(chatId)).toEqual(['One', 'First', 'Two', 'Other'])

  const [old] = messageAt(chatId, 3).versions
  app.chats.activate(old ?? '')
  expect(app.shown(chatId)).toEqual(['One', 'First', 'Two', 'Second'])
  // The old version is still the end of its own conversation.
  await app.ask('Three', { chatId })
  expect(app.last().options.start).toEqual({ kind: 'resume', sessionId: 's1' })
})

test('an edited message keeps the original with its answer', async () => {
  const chatId = await app.ask('One')
  app.answer('First', 'r1')
  app.chats.edit(messageAt(chatId, 0).id, { text: 'Uno', files: [] }, claude)
  await app.settled()
  expect(app.last().options.start).toEqual({ kind: 'fresh' })
  app.answer('Primero', 'r2')
  expect(app.shown(chatId)).toEqual(['Uno', 'Primero'])
  expect(messageAt(chatId, 0).versions).toHaveLength(2)
})

test('another model gets what it missed, and only that', async () => {
  const file: FileRef = { id: 'f', name: 'report.pdf', kind: 'document', size: 1, images: [], textLength: 8 }
  const chatId = await app.ask('One', { files: [file] })
  app.answer('First', 'r1')
  await app.ask('Two', { chatId, choice: chatgpt })
  expect(app.last().options.start).toEqual({ kind: 'fresh' })
  expect(app.last().sent[0]?.text).toContain('First')
  expect(app.last().sent[0]?.text).toContain('report.pdf')
  app.answer('Second', 'r2')
  await app.ask('Three', { chatId, choice: claude })
  expect(app.last().options.start).toEqual({ kind: 'resume', sessionId: 's1' })
  expect(app.last().sent[0]?.text).toContain('Second')
  expect(app.last().sent[0]?.text).not.toContain('First')
})

test('a branch never continues the original conversation in place', async () => {
  const chatId = await app.ask('One')
  app.answer('First', 'r1')
  const branch = app.chats.branch(messageAt(chatId, 1).id) ?? ''
  await app.ask('Two', { chatId: branch })
  expect(app.last().options.start).toEqual({ kind: 'fork', sessionId: 's1', ref: 'r1' })
  expect(app.shown(chatId)).toEqual(['One', 'First'])
})

test('a steer splits the answer where the model read it', async () => {
  const chatId = await app.ask('One')
  app.last().options.onEvent({ type: 'text', block: '1', delta: 'Start' })
  await app.ask('Shorter', { chatId })
  const [steer] = app.chats.view(chatId).queue.items
  expect(steer?.mode).toBe('steer')
  expect(app.last().steered).toHaveLength(1)
  app.last().options.onEvent({ type: 'read', id: steer?.id ?? '', ref: 'mid' })
  app.answer('End', 'r1')
  expect(app.shown(chatId)).toEqual(['One', 'Start', 'Shorter', 'End'])
  expect(app.chats.view(chatId).queue.items).toHaveLength(0)
})

test('queued messages go one by one, and Stop holds them', async () => {
  app.setFollowUp('queue')
  const chatId = await app.ask('One')
  await app.ask('Two', { chatId })
  await app.ask('Three', { chatId })
  app.answer('First', 'r1')
  await app.settled()
  expect(app.last().sent.at(-1)?.text).toBe('Two')
  app.chats.stop(chatId)
  expect(app.last().hasStopped).toBe(true)
  app.last().options.onEvent({ type: 'end', state: 'stopped' })
  expect(app.chats.view(chatId).queue).toMatchObject({ held: true, items: [{ text: 'Three' }] })
  app.chats.resume(chatId)
  await app.settled()
  expect(app.last().sent.at(-1)?.text).toBe('Three')
})

test('after a cut-off answer the conversation continues from before it', async () => {
  const chatId = await app.ask('One')
  app.answer('First', 'r1')
  await app.ask('Two', { chatId })
  app.last().options.onEvent({ type: 'text', block: 'x', delta: 'Half' })
  app.last().options.onEvent({ type: 'exit', error: '' })
  expect(messageAt(chatId, 3)).toMatchObject({ state: 'failed', error: expect.stringContaining('Claude stopped unexpectedly') })
  await app.ask('Three', { chatId })
  expect(app.last().options.start).toEqual({ kind: 'fork', sessionId: 's1', ref: 'r1' })
  expect(app.last().sent[0]?.text).toContain('Half')
})

test('a lost conversation is rebuilt from the chat', async () => {
  const chatId = await app.ask('One')
  app.answer('First', 'r1')
  app.chats.closeProvider('claude')
  await app.ask('Two', { chatId })
  app.last().options.onEvent({ type: 'lost' })
  await app.settled()
  expect(app.last().options.start).toEqual({ kind: 'fresh' })
  expect(app.last().sent[0]?.text).toContain('First')
})

test('search finds Cyrillic text in any case', async () => {
  const chatId = await app.ask('Расскажи про Борщ')
  app.answer('Свёкла', 'r1')
  expect(app.chats.search('борщ')[0]?.chatId).toBe(chatId)
  app.chats.delete(chatId)
  expect(app.chats.search('борщ')).toEqual([])
})

test('a model can find and read the other chats', async () => {
  const other = await app.ask('Borsch recipe')
  app.answer('Take beets', 'r1')
  await app.ask('Hello')
  const source = app.sources.at(-1)
  expect(source?.findChats('BEETS').map(({ id }) => id)).toEqual([other])
  expect(source?.findChats('hello')).toEqual([])
  expect(source?.findChats('').map(({ id }) => id)).toEqual([other])
  expect(source?.messages(other)?.map(messageText)).toEqual(['Borsch recipe', 'Take beets'])
  expect(source?.messages()?.[0]?.number).toBe(1)
  expect(source?.messages('gone')).toBeUndefined()
})

test('a new chat is not named after the id of another one', async () => {
  const other = await app.ask('Borsch recipe')
  const chatId = await app.ask(`Like ${other.toUpperCase()}, but green`)
  expect(app.chats.list().find(({ id }) => id === chatId)?.title).toBe('Like Borsch recipe, but green')
  expect(app.shown(chatId)[0]).toContain(other.toUpperCase())
})

test('only the latest idle conversation stays open', async () => {
  const first = await app.ask('One')
  app.answer('First', 'r1')
  const busy = await app.ask('Two')
  await app.ask('Three')
  app.answer('Third', 'r3')
  expect(app.agents.map((agent) => agent.isClosed)).toEqual([true, false, false])

  expect(app.chats.view(busy).messages.at(-1)?.state).toBe('streaming')
  await app.ask('Four', { chatId: first })
  expect(app.last().options.start).toMatchObject({ kind: 'resume' })
})

test('a file the app can’t read comes as a path, with a terminal to open it', async () => {
  const file: FileRef = { id: 'f', name: 'site.zip', kind: 'file', size: 1, images: [], textLength: 0, original: 'original.zip' }
  const chatId = await app.ask('One')
  expect(app.last().options.disk).toBeUndefined()
  // The answer has begun without a terminal, so the file waits for the next turn.
  app.chats.send({ chatId, text: 'Two', files: [file], choice: claude })
  expect(app.last().steered).toHaveLength(0)
  app.answer('First', 'r1')
  await app.settled()
  expect(app.agents).toHaveLength(2)
  expect(app.last().options.start).toEqual({ kind: 'resume', sessionId: 's1' })
  expect(app.last().options.disk).toEqual({ files: '/files', programs: '/programs', work: '/work' })
  expect(app.last().sent[0]?.text).toContain('[File: site.zip, at /files/f]')
})

test('an arrangement is kept, and can be dropped again', () => {
  const store = createStore(openDatabase(':memory:'))
  const [a, b, c] = [store.createChat('a'), store.createChat('b'), store.createChat('c')]
  const places = () => [a, b, c].map((id) => [store.summary(id)?.pinnedAt !== undefined, store.summary(id)?.position !== undefined])
  store.arrange({ pinned: [c], others: [b, a] })
  expect(places()).toEqual([[false, true], [false, true], [true, false]])
  expect(store.summary(b)?.position).toBeGreaterThan(store.summary(a)?.position ?? Infinity)
  // Unpinned in a list sorted by hand, it comes first.
  store.setPinned(c, false)
  expect(store.summary(c)?.position).toBeGreaterThanOrEqual(store.summary(b)?.position ?? Infinity)
  store.arrange({ pinned: [] })
  expect(places()).toEqual([[false, false], [false, false], [false, false]])
})

test('a found photo is known to the window before the answer shows it', async () => {
  const chatId = await app.ask('One')
  const [name] = app.sources.at(-1)!.keepPhotos(['https://x.org/1.jpg'])
  expect(app.events).toContainEqual({ type: 'photos', chatId, photos: ['https://x.org/1.jpg'] })
  app.answer(`![Lake](photo:${name}) ![Other](https://y.org/2.jpg)`, 'r1')
  const view = app.chats.view(chatId)
  expect(messageText(view.messages[1]!)).toBe('![Lake](https://x.org/1.jpg) ![Other](https://y.org/2.jpg)')
  expect(view.photos).toEqual(['https://x.org/1.jpg'])
})
