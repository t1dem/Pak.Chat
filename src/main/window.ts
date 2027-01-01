import { join } from 'node:path'
import { BrowserWindow, shell } from 'electron'
import type { Settings } from '@shared/types'
import { platform } from './platform'

/** Height of the header in the interface. The window buttons stay in its middle at every zoom. */
const headerHeight = 52

export const isWebLink = (url: string) => ['http:', 'https:', 'mailto:'].includes(URL.parse(url)?.protocol ?? '')

export const openLink = (url: string) => {
  if (isWebLink(url)) void shell.openExternal(url)
}

export function createWindow(address: string, settings: Settings) {
  const window = new BrowserWindow({
    width: 1080, height: 760, ...settings.window,
    minWidth: 480, minHeight: 400,
    show: false,
    title: 'Pak Chat',
    ...platform.window,
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true },
  })

  // The window only ever shows the app itself. Everything else belongs in the browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    openLink(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (URL.parse(url)?.origin === URL.parse(address)?.origin) return
    event.preventDefault()
    openLink(url)
  })
  // The one way out to the network that the rules for a page don't cover. The app has no calls.
  window.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  window.once('ready-to-show', () => window.show())
  void window.loadURL(address)
  return window
}

export function applyZoom(window: BrowserWindow, zoom: number) {
  window.webContents.setZoomFactor(zoom)
  if (platform.window.titleBarStyle !== 'hiddenInset') return
  window.setWindowButtonPosition({ x: 18, y: Math.round((headerHeight * zoom - 14) / 2) })
}
