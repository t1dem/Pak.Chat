import type { Api } from '../main/app'
import type { AppEvent, KeptFile } from './types'

/** The app's functions as the interface sees them: the same, but every answer takes a moment. */
export type RemoteApi = {
  [Name in keyof Api]: (...args: Parameters<Api[Name]>) => Promise<Awaited<ReturnType<Api[Name]>>>
}

export type Bridge = {
  call: (name: string, args: unknown[]) => Promise<unknown>
  /** Copies a file the user has chosen into the app. The page itself can't name a path. */
  keepFile: (file: File) => Promise<KeptFile>
  onEvent: (listener: (event: AppEvent) => void) => () => void
}
