import type { Bridge, RemoteApi } from '@shared/bridge'

declare global {
  interface Window {
    bridge: Bridge
  }
}

export const api = new Proxy({} as RemoteApi, {
  get: (_, name: string) => (...args: unknown[]) => window.bridge.call(name, args),
})

export const imageAddress = (fileId: string, name: string) => `pakchat://file/${fileId}/${name}`

/** The app loads the picture itself, for sites that don't let other apps show theirs. */
export const photoAddress = (url: string) => `pakchat://photo/?url=${encodeURIComponent(url)}`
