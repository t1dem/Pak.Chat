import type { AppEvent, Arrangement, ChatView, Comment, Draft, FileRef, ModelChoice, Provider, Versions, Workspace } from '@shared/types'
import { everyChat, type PrivateThing, privateThings, providers } from '@shared/types'
import { Archive, type LucideIcon, PinOff } from 'lucide-react'
import { create } from 'zustand'
import { api } from './api'
import { arrangementOf, sortIntoSections } from './chat-list'
import { slideProfiles } from './slide'

const emptyDraft: Draft = { text: '', files: [], comments: [] }
const isEmpty = (draft: Draft) => !draft.text && !draft.files.length && !draft.comments.length

type Toast = { id: number; icon: LucideIcon; text: string; undo?: () => void }

export type SettingsPage = 'accounts' | 'usage' | 'profiles' | 'appearance' | 'chat' | 'dictation' | 'shortcuts' | 'archive' | 'about'

type State = Workspace & {
  isLoaded: boolean
  chatId?: string
  /** Missing for a new chat, and for a moment while a chat is being loaded. */
  view?: ChatView
  draft: Draft
  /** The model chosen for the next message. */
  choice?: ModelChoice
  /** The message that the next send replaces, and the draft that comes back afterwards. */
  editing?: { messageId: string; draft: Draft }
  /** Too little room for both the list and the chat, so the list lies over the chat while it is open. */
  isNarrow: boolean
  isListOpen: boolean
  /** A message to scroll to once the chat shows it. */
  target?: string
  /** Pictures of other sites that the user has asked to see, until the app quits. */
  shownPhotos: string[]
  dialog?: 'settings' | 'search'
  /** Stays, so that the settings open where they were left. */
  settingsPage: SettingsPage
  versions?: Versions
  toast?: Toast
}

const narrow = matchMedia('(max-width: 640px)')

export const useStore = create<State>(() => ({
  isLoaded: false,
  isNarrow: narrow.matches,
  isListOpen: false,
  settingsPage: 'accounts',
  settings: {
    profiles: [], currentProfile: '', removedProfiles: [], followUp: 'steer', sendWith: 'return', readsOtherChats: true, dictationLanguage: 'auto', theme: 'system', isStreaming: false, hidden: [...privateThings], zoom: 1, sidebarWidth: 240, sidebarOpen: true, foldedSections: [], chatFilter: everyChat, favorites: [],
  },
  chats: [],
  accounts: {
    claude: { status: { state: 'checking' }, models: [] }, chatgpt: { status: { state: 'checking' }, models: [] },
  },
  draft: emptyDraft,
  shownPhotos: [],
  speech: {},
  installs: {},
  systemLanguages: [],
}))

const { getState: get, setState: set } = useStore

// Selectors

export const isSignedIn = (state: Pick<State, 'accounts'>, provider: Provider) => state.accounts[provider].status.state === 'signedIn'
export const findModel = (state: Pick<State, 'accounts'>, choice: ModelChoice | undefined) =>
  choice && state.accounts[choice.provider].models.find((model) => model.id === choice.model)

/** The chosen model, or a sensible one if the choice is gone. */
export function currentChoice(state: State): ModelChoice | undefined {
  const wanted = state.choice ?? state.view?.choice ?? state.lastChoice
  if (wanted) {
    const { status } = state.accounts[wanted.provider]
    if (status.state === 'checking') return wanted
    const model = findModel(state, wanted)
    if (model && status.state === 'signedIn') {
      return !wanted.effort || model.efforts.includes(wanted.effort) ? wanted : { ...wanted, effort: model.defaultEffort }
    }
  }
  for (const provider of providers) {
    if (!isSignedIn(state, provider)) continue
    const { models } = state.accounts[provider]
    const model = models.find((item) => item.isDefault) ?? models[0]
    if (model) return { provider, model: model.id, effort: model.defaultEffort }
  }
  return wanted
}

/** Emails are hidden all the time, and the rest in streamer mode. */
export const isHidden = (thing: PrivateThing) => ({ settings }: State) =>
  settings.hidden.includes(thing) && (settings.isStreaming || thing === 'emails')

/** True once it is known that no provider can answer. */
export const needsSignIn = (state: State) =>
  state.isLoaded && providers.every((provider) => !isSignedIn(state, provider) && state.accounts[provider].status.state !== 'checking')

export const canSend = (state: State) => {
  const choice = currentChoice(state)
  return choice !== undefined && isSignedIn(state, choice.provider)
}

export const isRunning = (state: State) => state.chats.some((chat) => chat.id === state.chatId && chat.running)

// Drafts

let draftTimer: ReturnType<typeof setTimeout> | undefined

function saveDraft() {
  if (!draftTimer) return
  clearTimeout(draftTimer)
  draftTimer = undefined
  const { chatId, draft, editing } = get()
  const saved = editing?.draft ?? draft
  void api.setDraft(chatId, isEmpty(saved) ? undefined : saved)
}

export function changeDraft(change: Partial<Draft>) {
  set(({ draft }) => ({ draft: { ...draft, ...change } }))
  draftTimer ??= setTimeout(saveDraft, 400)
}

const dropDraftTimer = () => {
  clearTimeout(draftTimer)
  draftTimer = undefined
}

export const addFiles = (files: FileRef[]) => changeDraft({ files: [...get().draft.files, ...files] })
export const setComments = (comments: Comment[]) => changeDraft({ comments })

// Opening

async function use(loading: Promise<Workspace>) {
  const workspace = await loading
  set({
    ...workspace, lastChoice: workspace.lastChoice, newDraft: workspace.newDraft, isLoaded: true, chatId: undefined, view: undefined,
    choice: undefined, editing: undefined, draft: workspace.newDraft ?? emptyDraft,
  })
}

export async function openChat(chatId: string | undefined, target?: string) {
  set({ isListOpen: false })
  if (chatId === get().chatId && get().isLoaded) return set({ target })
  saveDraft()
  const { view, draft } = { view: undefined, ...(await api.openChat(chatId)) }
  set({ chatId, view, draft: draft ?? emptyDraft, choice: undefined, editing: undefined, target })
}

export const newChat = () => openChat(undefined)

export const switchProfile = (id: string) => {
  const { profiles, currentProfile } = get().settings
  if (id === currentProfile) return
  saveDraft()
  const place = (id: string) => profiles.findIndex((profile) => profile.id === id)
  return slideProfiles(place(id) > place(currentProfile) ? 1 : -1, () => use(api.switchProfile(id)))
}
export const createProfile = (profile: Parameters<typeof api.createProfile>[0]) => {
  saveDraft()
  return slideProfiles(1, () => use(api.createProfile(profile)))
}
export const deleteProfile = async (id: string) => {
  // Another profile goes without touching the chat and the draft in the window.
  if (id !== get().settings.currentProfile) return void (await api.deleteProfile(id))
  dropDraftTimer()
  return slideProfiles(-1, () => use(api.deleteProfile(id)))
}

// Messages

const withComments = ({ text, comments }: Draft) =>
  [...comments.map(({ quote, note }) => `${quote.split('\n').map((line) => `> ${line}`).join('\n')}\n${note}`), text.trim()]
    .filter(Boolean).join('\n\n')

export async function send(isOpposite = false) {
  const state = get()
  const choice = currentChoice(state)
  const { draft, editing, chatId } = state
  if (!choice || !canSend(state) || isEmpty({ ...draft, text: draft.text.trim() })) return
  dropDraftTimer()
  if (editing) {
    set({ editing: undefined, draft: editing.draft })
    return api.edit(editing.messageId, { text: withComments(draft), files: draft.files }, choice)
  }
  set({ draft: emptyDraft, lastChoice: choice })
  const sentTo = await api.send({ chatId, text: withComments(draft), files: draft.files, choice, isOpposite })
  if (!chatId && get().chatId === undefined) await openChat(sentTo)
}

export const stop = () => {
  const { chatId } = get()
  if (chatId) void api.stop(chatId)
}

export const retry = (messageId: string) => {
  const choice = currentChoice(get())
  if (choice) void api.retry(messageId, choice)
}

export async function branch(messageId: string) {
  const chatId = await api.branch(messageId)
  if (chatId) await openChat(chatId)
}

export function startEditing(messageId: string) {
  const { view, draft, editing } = get()
  const message = view?.messages.find((item) => item.id === messageId)
  if (!message) return
  saveDraft()
  const text = message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
  set({ editing: { messageId, draft: editing?.draft ?? draft }, draft: { text, files: message.files, comments: [] } })
}

export const cancelEditing = () => set(({ editing, draft }) => ({ editing: undefined, draft: editing?.draft ?? draft }))

/** Puts a waiting message back into the field, before anything already written there. */
export async function editQueued(id: string) {
  const { chatId } = get()
  const item = chatId && (await api.unqueue(chatId, id))
  if (!item) return
  const { draft } = get()
  changeDraft({ text: [item.text, draft.text].filter(Boolean).join('\n\n'), files: [...item.files, ...draft.files] })
}

// The list

/** The chats in the sidebar, in the order they are shown. */
function chatsInOrder() {
  const { chats, settings } = get()
  const { pinned, groups } = sortIntoSections(chats, settings.chatFilter)
  return [...pinned, ...groups.flatMap((group) => group.chats)]
}

let toastId = 0
export const showToast = (icon: LucideIcon, text: string, undo?: () => void) => set({ toast: { id: ++toastId, icon, text, undo } })
export const hideToast = (id: number) => set(({ toast }) => (toast?.id === id ? { toast: undefined } : {}))

export function archive(chatId: string) {
  if (chatId === get().chatId) {
    const order = chatsInOrder()
    const index = order.findIndex((chat) => chat.id === chatId)
    void openChat((order[index + 1] ?? order[index - 1])?.id)
  }
  void api.setArchived(chatId, true)
  showToast(Archive, 'Chat archived', () => void api.setArchived(chatId, false).then(() => openChat(chatId)))
}

export async function setPinned(chatId: string, pinned: boolean) {
  const before = arrangementOf(get().chats)
  await api.setPinned(chatId, pinned)
  if (!pinned) showUnpinned(before)
}

const showUnpinned = (before: Arrangement) => showToast(PinOff, 'Chat unpinned', () => void api.arrange(before))

/** Keeps what dragging a chat has changed. */
export async function arrange(next: Arrangement) {
  const before = arrangementOf(get().chats)
  await api.arrange(next)
  if (next.pinned.length < before.pinned.length) showUnpinned(before)
}

export function stepChat(step: 1 | -1) {
  const order = chatsInOrder()
  const index = order.findIndex((chat) => chat.id === get().chatId)
  const next = index < 0 ? order[0] : order[index + step]
  if (next) void openChat(next.id)
}

// Settings

export function changeZoom(zoom: number) {
  const value = Math.round(Math.min(2.5, Math.max(0.7, zoom)) * 100) / 100
  if (value !== get().settings.zoom) void api.updatePreferences({ zoom: value })
}

export const isSidebarOpen = (state: State) => (state.isNarrow ? state.isListOpen : state.settings.sidebarOpen)

export function toggleSidebar() {
  const { isNarrow, isListOpen, settings } = get()
  if (isNarrow) set({ isListOpen: !isListOpen })
  else void api.updatePreferences({ sidebarOpen: !settings.sidebarOpen })
}

function run(command: Extract<AppEvent, { type: 'command' }>['command']) {
  const { zoom } = get().settings
  switch (command) {
    case 'newChat': return void newChat().then(() => set({ dialog: undefined }))
    case 'search': return set(({ dialog }) => ({ dialog: dialog === 'search' ? undefined : 'search' }))
    case 'settings': return set({ dialog: 'settings' })
    case 'toggleSidebar': return toggleSidebar()
    case 'zoomIn': return changeZoom(zoom + 0.1)
    case 'zoomOut': return changeZoom(zoom - 0.1)
    case 'zoomReset': return changeZoom(1)
    case 'previousChat': return stepChat(-1)
    case 'nextChat': return stepChat(1)
  }
}

function receive(event: AppEvent) {
  switch (event.type) {
    case 'chat':
      return set(({ chats }) => ({ chats: [...chats.filter((chat) => chat.id !== event.chat.id), event.chat] }))
    case 'chats':
      return set({ chats: event.chats })
    case 'chatRemoved':
      if (get().chatId === event.id) {
        dropDraftTimer()
        void newChat()
      }
      return set(({ chats }) => ({ chats: chats.filter((chat) => chat.id !== event.id) }))
    case 'view':
      return set(({ chatId }) => (chatId === event.view.id ? { view: event.view } : {}))
    case 'message':
      return set(({ view }) => {
        if (view?.id !== event.chatId) return {}
        const index = view.messages.findLastIndex((message) => message.id === event.message.id)
        return index < 0 ? {} : { view: { ...view, messages: view.messages.with(index, event.message) } }
      })
    case 'queue':
      return set(({ view }) => (view?.id === event.chatId ? { view: { ...view, queue: event.queue } } : {}))
    case 'photos':
      return set(({ view }) => (view?.id === event.chatId ? { view: { ...view, photos: event.photos } } : {}))
    case 'accounts': return set({ accounts: event.accounts })
    case 'settings': return set({ settings: event.settings })
    case 'speech': return set({ speech: event.speech })
    case 'installs': return set({ installs: event.installs })
    case 'command': return run(event.command)
  }
}

export const loadVersions = async () => set({ versions: await api.versions() })

export function start() {
  window.bridge.onEvent(receive)
  narrow.addEventListener('change', () => set({ isNarrow: narrow.matches, isListOpen: false }))
  window.addEventListener('beforeunload', saveDraft)
  window.addEventListener('blur', saveDraft)
  // The versions take a moment, so they are there before someone looks at them.
  void use(api.load()).then(loadVersions)
}
