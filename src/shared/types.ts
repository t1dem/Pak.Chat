import { z } from 'zod'
import type { SpeechStates } from './speech'

export const providerSchema = z.enum(['claude', 'chatgpt'])
export type Provider = z.infer<typeof providerSchema>
export const providers = providerSchema.options

export const providerNames: Record<Provider, string> = { claude: 'Claude', chatgpt: 'ChatGPT' }
/** The provider's own program, which signs in and answers on the user's plan. */
export const toolNames: Record<Provider, string> = { claude: 'Claude Code', chatgpt: 'Codex' }

export const choiceSchema = z.object({ provider: providerSchema, model: z.string(), effort: z.string().optional() })
export type ModelChoice = z.infer<typeof choiceSchema>

export const modelSchema = z.object({
  provider: providerSchema,
  /** What the provider's program accepts as the model name. */
  id: z.string(),
  name: z.string(),
  efforts: z.array(z.string()),
  defaultEffort: z.string().optional(),
  isDefault: z.boolean(),
  isOlder: z.boolean(),
})
export type ModelInfo = z.infer<typeof modelSchema>

export const fileSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The model gets what is in an image or a document. A file is on the disk, and the model looks into it itself. */
  kind: z.enum(['image', 'document', 'file']),
  size: z.number(),
  /** Names of the stored pictures: the image itself, or the pages of a document the model has to see. */
  images: z.array(z.string()),
  /** Length of the extracted text. */
  textLength: z.number(),
  /** Name of the stored original, for files and for documents that are shown the way they look. */
  original: z.string().optional(),
})
export type FileRef = z.infer<typeof fileSchema>

const stepState = z.enum(['running', 'done', 'failed'])
export const partSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('thought'), text: z.string() }),
  z.object({
    type: z.literal('search'),
    id: z.string(),
    state: stepState,
    query: z.string(),
    results: z.array(z.object({ title: z.string(), url: z.string() })),
  }),
  z.object({ type: z.literal('page'), id: z.string(), state: stepState, url: z.string() }),
  z.object({ type: z.literal('file'), id: z.string(), state: stepState, name: z.string() }),
  z.object({ type: z.literal('command'), id: z.string(), state: stepState, command: z.string(), title: z.string().optional() }),
  z.object({ type: z.literal('photos'), id: z.string(), state: stepState, query: z.string(), page: z.string() }),
  /** `chat` is the id of the chat that was read, if it was another one. */
  z.object({ type: z.literal('history'), id: z.string(), state: stepState, chat: z.string().optional() }),
  z.object({ type: z.literal('chats'), id: z.string(), state: stepState, query: z.string() }),
  /** The provider's program has replaced its older messages with a summary to make room. The sizes are in tokens. */
  z.object({ type: z.literal('compaction'), id: z.string(), state: stepState, before: z.number().optional(), after: z.number().optional() }),
])
export type Part = z.infer<typeof partSchema>
/** Something the model did before or between its texts. */
export type Step = Exclude<Part, { type: 'text' | 'compaction' }>
/** What a program reports as running and then as done. */
export type ToolStep = Exclude<Part, { type: 'text' | 'thought' }>
export type Compaction = Extract<Part, { type: 'compaction' }>

export const messageStates = ['done', 'streaming', 'stopped', 'failed'] as const

export type Message = {
  id: string
  role: 'user' | 'assistant'
  state: (typeof messageStates)[number]
  error?: string
  parts: Part[]
  files: FileRef[]
  created: number
  choice?: ModelChoice
  /** Every version of this message, oldest first, with this one among them. */
  versions: string[]
}

export type QueuedMessage = {
  id: string
  text: string
  files: FileRef[]
  /** A steer is already with the model and waits for its next step. */
  mode: 'steer' | 'queue'
}

export type ChatSummary = {
  id: string
  title: string
  isBranch: boolean
  /** Of the model chosen last. */
  provider?: Provider
  created: number
  updated: number
  /** Only on pinned chats. The latest one stands first. */
  pinnedAt?: number
  /** Set on the other chats once they are sorted by hand. The highest one stands first. */
  position?: number
  archived: boolean
  unread: boolean
  running: boolean
}

/** The ids of the pinned chats and of the others, in order. Without `others`, those are sorted by activity. */
export type Arrangement = { pinned: string[]; others?: string[] }

export type Queue = { items: QueuedMessage[]; held: boolean }

export type ChatView = {
  id: string
  choice?: ModelChoice
  messages: Message[]
  queue: Queue
  /** Addresses of the photos that the app has found itself for this chat. */
  photos: string[]
}

export const commentSchema = z.object({
  id: z.string(),
  messageId: z.string(),
  quote: z.string(),
  note: z.string(),
  /** Which visual of the message the quote is in. Without one it is in the text. */
  visual: z.number().optional(),
  /** Position of the quote in the visible text of the message or the visual. */
  start: z.number(),
  end: z.number(),
})
export type Comment = z.infer<typeof commentSchema>

export const draftSchema = z.object({
  text: z.string(),
  files: z.array(fileSchema),
  comments: z.array(commentSchema),
})
export type Draft = z.infer<typeof draftSchema>

export type AccountStatus =
  | { state: 'checking' | 'notInstalled' | 'signedOut' }
  /** The page is missing until the provider's program hands it over. */
  | { state: 'signingIn'; page?: string }
  /** A metered account pays for what it uses, so it has neither a plan nor limits. */
  | { state: 'signedIn'; email?: string; plan?: string; isMetered?: boolean }

/** The ways into an account that Claude Code has, by the names of its options. */
export type ClaudeSignIn = 'claudeai' | 'console' | 'sso'

export const usageLimitSchema = z.object({ label: z.string(), usedPercent: z.number(), resetsAt: z.number().optional() })
export type UsageLimit = z.infer<typeof usageLimitSchema>

/** Programs of providers that are being installed, or couldn't be. The size is missing until the download starts. */
export type Installs = Partial<Record<Provider, { state: 'loading'; received: number; size?: number } | { state: 'failed'; isFull: boolean }>>

export type Account = {
  status: AccountStatus
  models: ModelInfo[]
  /** The last known ones. Empty if the provider doesn't say. */
  limits?: UsageLimit[]
  error?: string
}
export type Accounts = Record<Provider, Account>

export type TokenTypes = { input: number; cacheRead: number; cacheWrite: number; output: number }
/** What a model has used in one hour. Without a known price there is no cost. */
export type UsageEntry = { hour: number; provider: Provider; model: string; tokens: TokenTypes; cost?: TokenTypes & { search: number } }

export const profileSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The name of a Lucide icon. */
  icon: z.string().default('user-round'),
})
export type Profile = z.infer<typeof profileSchema>

/** What a stream or a shared screen doesn't have to show. */
export const privateThings = ['titles', 'emails'] as const
export type PrivateThing = (typeof privateThings)[number]

/** Which chats the sidebar shows, and how. */
export const chatFilterSchema = z.object({
  status: z.enum(['active', 'archived', 'all']),
  group: z.enum(['none', 'date', 'provider']),
})
export type ChatFilter = z.infer<typeof chatFilterSchema>
export const everyChat: ChatFilter = { status: 'active', group: 'none' }

export const settingsSchema = z.object({
  profiles: z.array(profileSchema).min(1),
  currentProfile: z.string(),
  /** Deleted profiles whose sign-ins and files are still to be removed. */
  removedProfiles: z.array(z.string()).default([]),
  /** What Enter does while the model is answering. */
  followUp: z.enum(['steer', 'queue']).default('steer'),
  /** What sends a message: Return, or only ⌘ Return. */
  sendWith: z.enum(['return', 'modReturn']).default('return'),
  /** Whether a model may look into chats other than its own. */
  readsOtherChats: z.boolean().default(true),
  /** The language of dictation, or `auto` to find it out. `dictatedLast` is where that starts. */
  dictationLanguage: z.string().default('auto'),
  dictatedLast: z.string().optional(),
  theme: z.enum(['system', 'light', 'dark']).default('system'),
  /** Streamer mode, and what it hides. Emails stay hidden without it too. */
  isStreaming: z.boolean().default(false),
  // Older settings also name things that are no longer hidden.
  hidden: z.array(z.string()).transform((names) => privateThings.filter((thing) => names.includes(thing))).default([...privateThings]),
  zoom: z.number().min(0.7).max(2.5).default(1),
  sidebarWidth: z.number().min(190).max(360).default(240),
  sidebarOpen: z.boolean().default(true),
  /** Parts of the chat list that show only their heading. */
  foldedSections: z.array(z.enum(['pinned', 'chats'])).default([]),
  chatFilter: chatFilterSchema.default(everyChat),
  favorites: z.array(z.string()).default([]),
  window: z.object({ x: z.number().optional(), y: z.number().optional(), width: z.number(), height: z.number() }).optional(),
})
export type Settings = z.infer<typeof settingsSchema>
export type Preferences = Pick<Settings, 'followUp' | 'sendWith' | 'readsOtherChats' | 'dictationLanguage' | 'dictatedLast' | 'theme' | 'isStreaming' | 'hidden' | 'zoom' | 'sidebarWidth' | 'sidebarOpen' | 'foldedSections' | 'chatFilter' | 'favorites'>

export type Workspace = {
  settings: Settings
  chats: ChatSummary[]
  accounts: Accounts
  /** The model new chats start with. */
  lastChoice?: ModelChoice
  newDraft?: Draft
  speech: SpeechStates
  installs: Installs
  /** The languages the user reads, the best one first. */
  systemLanguages: string[]
}

export type SearchResult = { chatId: string; messageId?: string; title: string; snippet?: string }

export type NewFile = {
  name: string
  kind: FileRef['kind']
  size: number
  text: string
  images: { type: 'png' | 'jpeg'; data: Uint8Array }[]
  original?: Uint8Array
  /** The copy that `keepFile` has made, when it is the original. */
  kept?: KeptFile
}

/** A copy of a file the user has chosen. It is not attached yet. */
export type KeptFile = { id: string; original: string }

export type Command =
  | 'newChat' | 'search' | 'settings' | 'toggleSidebar' | 'zoomIn' | 'zoomOut' | 'zoomReset' | 'previousChat' | 'nextChat'

/** The keys of the commands, the way Electron writes them. */
export const commandKeys: Record<Command, string> = {
  newChat: 'CmdOrCtrl+N', search: 'CmdOrCtrl+K', settings: 'CmdOrCtrl+,', toggleSidebar: 'Ctrl+Cmd+S',
  previousChat: 'Alt+CmdOrCtrl+Up', nextChat: 'Alt+CmdOrCtrl+Down',
  zoomIn: 'CmdOrCtrl+=', zoomOut: 'CmdOrCtrl+-', zoomReset: 'CmdOrCtrl+0',
}

/** An error in the window. The message is missing if it may quote a chat. */
export type PageError = { name: string; message?: string; stack: string }

/** Versions of the app and of the providers' programs that are installed. */
export type Versions = { app: string; tools: Partial<Record<Provider, string>> }

export type AppEvent =
  | { type: 'chat'; chat: ChatSummary }
  | { type: 'chats'; chats: ChatSummary[] }
  | { type: 'chatRemoved'; id: string }
  | { type: 'view'; view: ChatView }
  | { type: 'message'; chatId: string; message: Message }
  | { type: 'queue'; chatId: string; queue: Queue }
  | { type: 'photos'; chatId: string; photos: string[] }
  | { type: 'accounts'; accounts: Accounts }
  | { type: 'settings'; settings: Settings }
  | { type: 'speech'; speech: SpeechStates }
  | { type: 'installs'; installs: Installs }
  | { type: 'command'; command: Command }

/** Names a model that is no longer offered, such as "GPT-6 Luna" for `gpt-6-luna`. */
export const modelName = (id: string) =>
  id.replace(/^claude-|-\d{8}|\[.*\]$/g, '').replace(/(\d)-(?=\d)/g, '$1.').split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ').replace(/^Gpt /, 'GPT-')

/**
 * The id of a chat inside a text, also right next to a word or another id. Splitting by it keeps the ids, as
 * every second piece.
 */
export const chatId = /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/i

export const messageText = (message: Pick<Message, 'parts'>) =>
  message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n\n')

/**
 * Finds the models whose answers this one's provider had not seen and got as text. A provider keeps
 * its own conversation, so these are the answers of the other one since its last turn.
 */
export function handoffSources(messages: Pick<Message, 'role' | 'state' | 'parts' | 'choice'>[], index: number): ModelChoice[] {
  const answer = messages[index]
  if (answer?.role !== 'assistant' || !answer.choice || (answer.state === 'failed' && !answer.parts.length)) return []
  const sources = new Map<string, ModelChoice>()
  for (const { role, parts, choice } of messages.slice(0, index).reverse()) {
    if (role !== 'assistant' || !choice || !parts.length) continue
    if (choice.provider === answer.choice.provider) break
    sources.set(choice.model, choice)
  }
  return [...sources.values()].reverse()
}
