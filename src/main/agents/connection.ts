import type { AccountStatus, ClaudeSignIn, ModelInfo, UsageLimit } from '@shared/types'
import type { Agent, AgentOptions } from './agent'

/**
 * Everything the app needs from a provider. The rest of the app goes through this and never asks which provider it
 * is, so a new one is complete once it has a connection.
 */
export type Connection = {
  start: (options: AgentOptions) => Agent
  /** Whether the provider's own copy of a conversation is gone. If not, the app tries again later. */
  deleteSession: (id: string) => Promise<boolean>
  /** Who is signed in. Nothing if nobody is. */
  account: () => Promise<AccountStatus & { state: 'signedIn' } | undefined>
  models: () => Promise<ModelInfo[]>
  /** How much of the subscription is used up. */
  limits: () => Promise<UsageLimit[]>
  /** Ends when the sign-in does, whatever came of it. `show` opens its page for the user. Only Claude has more than one way in. */
  signIn: (signal: AbortSignal, show: (page: string) => void, method?: ClaudeSignIn) => Promise<void>
  signOut: () => Promise<void>
  /** A part of the id of the provider's fastest models, for work the user doesn't see. */
  quickModel: string
  close: () => void
}
