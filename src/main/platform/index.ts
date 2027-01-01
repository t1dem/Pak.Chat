import type { BrowserWindowConstructorOptions } from 'electron'
import { darwin } from './darwin'

/** Everything that differs between operating systems. A new system needs its own file here. */
export type Platform = {
  /** Where the providers' programs are usually installed. Apps don't get the shell's PATH. */
  toolFolders: string[]
  toolFile: (name: string) => string
  /** What OpenAI calls this system and processor in its downloads. */
  codexTarget: string
  /** Where programs and disks keep what a model must not see, besides the home folder. */
  privateFolders: string[]
  /** Tells a model what every computer with this system has for looking into files. */
  builtIn: string
  window: BrowserWindowConstructorOptions
  /** Whether the app stays open, with its chats at work, after its window is closed. */
  staysOpen: boolean
  /** Creates a program that stands in for the browser and writes the address it gets to `address`. */
  standInBrowser: (folder: string) => Promise<{ program: string; address: string }>
  /** Turns an image that only the system can read into a PNG. */
  convertImage: (data: Uint8Array, extension: string) => Promise<Uint8Array | undefined>
  /** Whether the system lets the app listen. The first time it asks the user. */
  askForMicrophone: () => Promise<boolean>
  openMicrophoneSettings: () => Promise<void>
}

const platforms: Partial<Record<NodeJS.Platform, Platform>> = { darwin }

const current = platforms[process.platform]
if (!current) throw new Error(`Pak Chat does not run on ${process.platform} yet.`)
export const platform = current
