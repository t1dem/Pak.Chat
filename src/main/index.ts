import { createReadStream, existsSync } from 'node:fs'
import { stat, writeFile } from 'node:fs/promises'
import { join, normalize, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { app, type BrowserWindow, dialog, ipcMain, nativeTheme, net, powerSaveBlocker, protocol, session, shell } from 'electron'
import type { AppEvent } from '@shared/types'
import { stopAllTools } from './agents/tool'
import { createApp } from './app'
import { errorText, log, openLog } from './log'
import { setMenu } from './menu'
import { createPhotoBrowser } from './photo-browser'
import { platform } from './platform'
import { loadPhoto } from './web'
import { applyZoom, createWindow, openLink } from './window'

const scheme = 'pakchat'
const interfaceFolder = join(import.meta.dirname, '../renderer')
const devServer = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const address = devServer ?? `${scheme}://app/index.html`

/** Answers can contain any HTML. It is cleaned before it is shown, and this is the second wall. */
const contentPolicy = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
  `img-src 'self' ${scheme}: https: data: blob:`, `media-src ${scheme}:`, `frame-src ${scheme}://visual`, "font-src 'self' data:", "connect-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ')

/** A visual in an answer: its scripts run, but it has no site, no network and no way into the app. */
const visualPolicy = [
  'sandbox allow-scripts', "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'", 'img-src data:', 'font-src data:',
  "base-uri 'none'", "form-action 'none'",
].join('; ')
/** The app hands over the content as the name of the frame. */
const visualPage = '<!doctype html><meta charset="utf-8"><script>delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection; document.write(window.name)</script>'

app.setName('Pak.Chat')
/** A build in development must not touch the chats of the installed app. */
const dataName = app.isPackaged ? 'Pak.Chat' : 'Pak.Chat Dev'
// The app used to be called AIChat. Sign-ins and conversations depend on the path of this folder, so an old one stays where it is.
const oldData = join(app.getPath('appData'), dataName.replace('Pak.Chat', 'AIChat'))
app.setPath('userData', process.env.PAK_CHAT_DATA ?? (existsSync(oldData) ? oldData : join(app.getPath('appData'), dataName)))
protocol.registerSchemesAsPrivileged([{ scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }])

/** A player asks for the part of a video it is about to show. */
async function serveFile(path: string, range: string | null) {
  const [, first, last] = /^bytes=(\d+)-(\d*)$/.exec(range ?? '') ?? []
  if (!first) return net.fetch(pathToFileURL(path).href)
  const { size } = await stat(path)
  const start = Number(first)
  const end = Math.min(last ? Number(last) : size - 1, size - 1)
  if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
  return new Response(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, {
    status: 206,
    headers: { 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1), 'accept-ranges': 'bytes' },
  })
}

/** In a folder of its own, because the one around it holds the chats and the sign-ins. */
const logFile = join(app.getPath('userData'), 'log', 'pak-chat.log')
process.on('uncaughtExceptionMonitor', (error) => log(`The app had an error. ${errorText(error, true)}`))
process.on('unhandledRejection', (error) => {
  console.error(error)
  log(`The app had an error. ${errorText(error, true)}`)
})

if (app.requestSingleInstanceLock()) void app.whenReady().then(start)
else app.quit()

function start() {
  openLog(logFile)
  log(`Started. Pak.Chat ${app.getVersion()}, ${process.platform} ${process.getSystemVersion()}, ${process.arch}`)
  let window: BrowserWindow | undefined
  let isQuitting = false
  let blocker: number | undefined

  const servePhoto = (url: string) =>
    loadPhoto(new URL(url).searchParams.get('url') ?? '').catch(() => new Response(null, { status: 404 }))

  const core = createApp({
    folder: app.getPath('userData'),
    programs: app.isPackaged ? join(process.resourcesPath, 'programs') : join(app.getAppPath(), 'programs', `${process.platform}-${process.arch}`),
    version: app.getVersion(),
    systemLanguages: app.getPreferredSystemLanguages(),
    photos: createPhotoBrowser(servePhoto, scheme, (url) => `${scheme}://photo/?url=${encodeURIComponent(url)}`),
    emit(event) {
      send(event)
      if (event.type === 'settings' && nativeTheme.themeSource !== event.settings.theme) nativeTheme.themeSource = event.settings.theme
      if (event.type === 'settings' && window && !window.isDestroyed() && window.webContents.getZoomFactor() !== event.settings.zoom) {
        applyZoom(window, event.settings.zoom)
      }
    },
    openPage: openLink,
    showLog: () => shell.showItemInFolder(logFile),
    isWindowActive: () => window?.isFocused() ?? false,
    onRunningChange(isRunning) {
      // macOS slows down an app without a visible window, and answers would slow down with it.
      if (isRunning && blocker === undefined) blocker = powerSaveBlocker.start('prevent-app-suspension')
      if (!isRunning && blocker !== undefined) {
        powerSaveBlocker.stop(blocker)
        blocker = undefined
      }
    },
    async saveFile(name, data) {
      if (!window) return
      const { filePath } = await dialog.showSaveDialog(window, { defaultPath: join(app.getPath('downloads'), name) })
      if (filePath) await writeFile(filePath, data)
    },
  })

  nativeTheme.themeSource = core.settings.current.theme

  const send = (event: AppEvent) => {
    if (window && !window.isDestroyed()) window.webContents.send('event', event)
  }

  const serve = async (url: string, range: string | null) => {
    const { host, pathname } = new URL(url)
    if (host === 'photo') return servePhoto(url)
    if (host === 'visual') return new Response(visualPage, { headers: { 'content-type': 'text/html', 'content-security-policy': visualPolicy } })
    const parts = decodeURIComponent(pathname).split('/').slice(1)
    if (host === 'file') return serveFile(core.filePath(parts[0] ?? '', parts[1] ?? ''), range)
    const path = normalize(join(interfaceFolder, ...parts))
    if (host !== 'app' || !path.startsWith(interfaceFolder + sep)) throw new Error('Not found')
    const response = await net.fetch(pathToFileURL(path).href)
    const headers = new Headers(response.headers)
    headers.set('content-security-policy', contentPolicy)
    return new Response(response.body, { status: response.status, headers })
  }
  // An answer can name any picture, so missing files are nothing special.
  protocol.handle(scheme, ({ url, headers }) => serve(url, headers.get('range')).catch(() => new Response(null, { status: 404 })))

  // The interface needs nothing but the clipboard, and the microphone for dictation. A visual in an answer gets neither.
  session.defaultSession.setPermissionRequestHandler((_, permission, answer, details) => {
    const isMicrophone = permission === 'media' && 'mediaTypes' in details && details.mediaTypes?.join() === 'audio'
    answer(details.isMainFrame && (permission === 'clipboard-sanitized-write' || isMicrophone))
  })

  /** The window gets the error too, and often has to go on without telling the user why. */
  const logged = async (name: string, work: () => unknown) => {
    try {
      return await work()
    } catch (error) {
      log(`${name} failed. ${errorText(error, true)}`)
      throw error
    }
  }

  ipcMain.handle('keepFile', (event, name: string, source: string | Uint8Array) => {
    if (event.senderFrame !== window?.webContents.mainFrame) throw new Error('Not allowed')
    return logged('keepFile', () => core.keepFile(name, source))
  })

  ipcMain.handle('call', (event, name: string, args: unknown[]) => {
    if (event.senderFrame !== window?.webContents.mainFrame || !Object.hasOwn(core.api, name)) throw new Error('Not allowed')
    const method: (...args: never[]) => unknown = core.api[name as keyof typeof core.api]
    return logged(name, () => method(...(args as never[])))
  })

  const openWindow = () => {
    if (window && !window.isDestroyed()) {
      window.show()
      return
    }
    const opened = createWindow(address, core.settings.current)
    window = opened
    opened.webContents.on('did-finish-load', () => applyZoom(opened, core.settings.current.zoom))
    opened.on('focus', core.markRead)
    opened.on('close', (event) => {
      core.settings.update({ window: opened.getNormalBounds() })
      if (isQuitting || !platform.staysOpen) return
      event.preventDefault()
      // Hiding a full-screen window would leave an empty screen behind.
      if (!opened.isFullScreen()) return opened.hide()
      opened.once('leave-full-screen', () => opened.hide())
      opened.setFullScreen(false)
    })
    // The chats live outside the window, so a crashed page only has to be loaded again.
    opened.webContents.on('render-process-gone', (_, { reason, exitCode }) => {
      if (isQuitting) return
      log(`The window crashed: ${reason}, ${exitCode}`)
      opened.webContents.reload()
    })
  }

  setMenu((command) => {
    openWindow()
    send({ type: 'command', command })
  })
  openWindow()

  app.on('child-process-gone', (_, { type, reason, exitCode }) => !isQuitting && reason !== 'clean-exit' && log(`A part of the app ended: ${type}, ${reason}, ${exitCode}`))
  app.on('activate', openWindow)
  app.on('second-instance', openWindow)
  app.on('window-all-closed', () => !platform.staysOpen && app.quit())
  app.on('before-quit', () => {
    isQuitting = true
  })
  app.on('will-quit', () => {
    core.close()
    stopAllTools()
  })
}
