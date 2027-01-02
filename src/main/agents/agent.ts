import type { ModelChoice, Part, ToolStep } from '@shared/types'
import type { EncodedImage } from '../files'
import type { Spent } from '../usage'

export type AgentInput = { id: string; text: string; images: EncodedImage[] }

/** Levels a chat can use. The others start agents or keep working in the background. */
export const chatEfforts = ['low', 'medium', 'high', 'xhigh', 'max']

/** Where a conversation on the provider's side begins. */
export type Start =
  | { kind: 'fresh' }
  | { kind: 'resume'; sessionId: string }
  /** Continues from an earlier point and leaves the original conversation as it is. */
  | { kind: 'fork'; sessionId: string; ref: string }

export type AgentEvent =
  | { type: 'session'; id: string }
  /** The saved conversation is gone, so the turn did not begin. */
  | { type: 'lost' }
  /** Consecutive pieces with the same block belong to one paragraph flow. */
  | { type: 'text' | 'thought'; block: string; delta: string }
  | { type: 'step'; step: ToolStep }
  /** The model has read a message sent during its turn. `ref` is where the conversation can be cut before it. */
  | { type: 'read'; id: string; ref?: string }
  /** `ref` is where the conversation can be cut after this turn. */
  | { type: 'end'; state: 'done' | 'stopped'; ref?: string }
  | { type: 'end'; state: 'failed'; error: string }
  /** The program is gone. A turn in progress has ended with it. */
  | { type: 'exit'; error: string }

/** One conversation with a model. It answers one turn at a time. */
export type Agent = {
  send: (input: AgentInput, choice: ModelChoice) => void
  /** Hands over a message while the model is answering. */
  steer: (input: AgentInput) => void
  interrupt: () => void
  close: () => void
  /** Whether the next message can go to a different model in the same conversation. */
  accepts: (choice: ModelChoice) => boolean
  /** Whether it answers a message that it got during a turn and hasn't read by the end of it, without being asked again. */
  readsLeftovers: boolean
}

/** Folders for a chat with files the model looks into itself: the files and the app's programs, which it can read, and one to write in. */
export type Disk = { files: string; programs: string; work: string }

export type AgentOptions = {
  choice: ModelChoice
  start: Start
  systemPrompt: string
  /** Address of the server with this chat's tools. Without it the model gets no tools at all. */
  toolsUrl?: string
  /** With it the model gets a terminal that reaches these folders and nothing else of the user's, and no network. */
  disk?: Disk
  onEvent: (event: AgentEvent) => void
}

/** Hears what every answer has taken, also when nobody waits for the answer any more. */
export type OnSpent = (spent: Spent) => void

/** Turns a call of one of the app's own tools into a step the user can read. */
export function chatToolStep(id: string, name: string, input: unknown, state: ToolStep['state']): ToolStep {
  const read = (key: string) => String((typeof input === 'object' && input ? Object.entries(input).find(([name]) => name === key)?.[1] : undefined) ?? '')
  if (name === 'open_file') return { type: 'file', id, state, name: read('name') }
  if (name === 'find_photos') return { type: 'photos', id, state, query: read('query'), page: read('page') }
  if (name === 'find_chats') return { type: 'chats', id, state, query: read('query') }
  return { type: 'history', id, state, chat: read('chat') || undefined }
}

export function addStep(parts: Part[], step: ToolStep): Part[] {
  const index = parts.findLastIndex((part) => 'id' in part && part.id === step.id)
  return index < 0 ? [...parts, step] : parts.with(index, step)
}
