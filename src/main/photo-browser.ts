import { BrowserWindow, session, type Session } from 'electron'
import { z } from 'zod'
import type { Photo, PhotoBrowser } from './chat/photos'
import { isPublicAddress } from './web'

const foundSchema = z.array(z.object({ url: z.string(), title: z.string(), width: z.number(), height: z.number() }))

/** Runs inside the page: scrolls to wake up pictures that load late, then reads all of them. */
const collect = `(async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 14000); y += innerHeight * 0.8) { scrollTo(0, y); await wait(110) }
  await wait(400)
  const found = []
  const add = (url, title, width, height) => { try { found.push({ url: new URL(url, location.href).href, title: (title || '').replace(/\\s+/g, ' ').trim().slice(0, 160), width: Math.round(width), height: Math.round(height) }) } catch {} }
  const largest = (set) => (set || '').split(/,\\s+/).map((item) => item.trim().split(/\\s+/)).filter(([url]) => url).sort((a, b) => parseFloat(b[1] || '1') - parseFloat(a[1] || '1'))[0]?.[0]
  for (const meta of document.querySelectorAll('meta[property="og:image"],meta[name="og:image"],meta[name="twitter:image"]')) add(meta.content, 'Main picture of the page', 1200, 630)
  for (const image of document.images) {
    const box = image.getBoundingClientRect()
    const width = Math.max(image.naturalWidth, box.width), height = Math.max(image.naturalHeight, box.height)
    if (width < 200 || height < 130) continue
    const sets = [...(image.closest('picture')?.querySelectorAll('source') ?? [])].map((source) => source.srcset)
    const caption = image.alt || image.closest('figure')?.querySelector('figcaption')?.textContent || image.title || image.closest('a')?.textContent
    const source = largest(image.srcset) || largest(image.dataset.srcset) || image.currentSrc || image.dataset.src || largest(sets[0]) || image.src
    if (source) add(source, caption, width, height)
  }
  for (const video of document.querySelectorAll('video[poster]')) add(video.poster, video.title, 640, 360)
  for (const element of [...document.querySelectorAll('div,section,a,span,figure,li,header')].slice(0, 6000)) {
    const box = element.getBoundingClientRect()
    if (box.width < 200 || box.height < 130) continue
    const url = /url\\(["']?(.+?)["']?\\)/.exec(getComputedStyle(element).backgroundImage)?.[1]
    if (url) add(url, element.getAttribute('aria-label') || element.textContent, box.width, box.height)
  }
  return found.filter(({ url }) => /^https?:/.test(url))
})()`

/** Runs on the sheet: waits for every picture, gives a failed one a second way, and removes what never opens. */
const settle = `(async () => {
  const opens = (image) => image.complete && image.naturalWidth ? Promise.resolve(true) : new Promise((done) => {
    if (image.complete && image.src) return done(false)
    image.onload = () => done(true); image.onerror = () => done(false); setTimeout(() => done(false), 7000)
  })
  const results = await Promise.all([...document.images].map(async (image) => {
    if (await opens(image)) return true
    image.src = image.dataset.other
    return opens(image)
  }))
  const figures = [...document.querySelectorAll('figure')]
  results.forEach((isOpen, index) => { if (!isOpen) figures[index].remove() })
  document.querySelectorAll('figcaption').forEach((caption, index) => { caption.textContent = index + 1 })
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  return { results, height: document.body.scrollHeight }
})()`
const settled = z.object({ results: z.array(z.boolean()), height: z.number() })

/** The same picture in two sizes often differs only in these. */
const keyOf = (address: string) => {
  const url = new URL(address)
  for (const name of ['w', 'h', 'width', 'height', 'q', 'quality', 'fit', 'crop', 'auto', 'dpr', 'resize', 'size']) url.searchParams.delete(name)
  return url.host + url.pathname + url.search
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

/** `proxied` gives the address under which the app loads a picture by itself. */
export function createPhotoBrowser(serve: (url: string) => Promise<Response>, scheme: string, proxied: (url: string) => string): PhotoBrowser {
  let browser: Session | undefined

  /** Kept in memory and apart from everything else: no cookies, sign-ins or permissions, and no way into the user's network. */
  const open = () => {
    if (browser) return browser
    const created = session.fromPartition('photos')
    created.setUserAgent(created.getUserAgent().replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari|Version)[\w.-]+\/[\d.]+(?= |$)/g, ''))
    created.setPermissionRequestHandler((_, __, answer) => answer(false))
    created.on('will-download', (event) => event.preventDefault())
    created.protocol.handle(scheme, ({ url }) => serve(url))
    const hosts = new Map<string, Promise<boolean>>()
    const isPublic = (host: string) => {
      const known = hosts.get(host) ?? created.resolveHost(host).then(({ endpoints }) => endpoints.every(({ address }) => isPublicAddress(address)), () => false)
      hosts.set(host, known)
      return known
    }
    created.webRequest.onBeforeRequest(({ url }, answer) => {
      const { protocol, hostname } = new URL(url)
      if (!/^(https?|wss?):$/.test(protocol)) return answer({ cancel: protocol === 'file:' })
      void isPublic(hostname.replace(/[[\]]/g, '')).then((isAllowed) => answer({ cancel: !isAllowed }))
    })
    browser = created
    return created
  }

  const withWindow = async <T>(work: (window: BrowserWindow) => Promise<T>) => {
    const window = new BrowserWindow({
      show: false, width: 1280, height: 900, focusable: false, skipTaskbar: true,
      webPreferences: { session: open(), sandbox: true, contextIsolation: true, backgroundThrottling: false },
    })
    window.webContents.setAudioMuted(true)
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    let timer: NodeJS.Timeout | undefined
    try {
      return await Promise.race([
        work(window),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Too slow')), 30_000)
        }),
      ])
    } finally {
      clearTimeout(timer)
      window.destroy()
    }
  }

  /** Runs apart from the page's own scripts, so they can't interfere. */
  const run = (window: BrowserWindow, code: string): Promise<unknown> => window.webContents.executeJavaScriptInIsolatedWorld(1, [{ code }])

  return {
    list: (page) => withWindow(async (window) => {
      if (!/^https?:\/\//.test(page)) throw new Error('Not a web page')
      // Some pages never finish loading, so what is there after a while has to do.
      const loading = window.loadURL(page)
      await Promise.race([loading, new Promise((done) => setTimeout(done, 9000))])
      const address = window.webContents.getURL()
      const found = new Map<string, Photo>()
      for (const { url, title, width, height } of foundSchema.parse(await run(window, collect))) {
        if (width > height * 5 || found.has(keyOf(url))) continue
        found.set(keyOf(url), { url, title, size: `${width}×${height}` })
      }
      loading.catch(() => {})
      // The address of a picture itself opens as a page with that picture.
      return found.size || !/\.(jpe?g|png|webp|gif|avif|svg)$/i.test(new URL(address).pathname) ? [...found.values()] : [{ url: address, title: '' }]
    }),

    check: (photos) => photos.length ? withWindow(async (window) => {
      const tiles = photos.map(({ url }) =>
        `<figure><img referrerpolicy="no-referrer" src="${escape(url)}" data-other="${escape(proxied(url))}"><figcaption></figcaption></figure>`).join('')
      const page = `<!doctype html><meta charset="utf-8"><style>body{margin:0;width:960px;display:grid;grid-template-columns:repeat(4,1fr);gap:4px;background:#fff}
        figure{margin:0;position:relative;height:170px;background:#ddd}img{width:100%;height:100%;object-fit:contain}
        figcaption{position:absolute;left:0;top:0;padding:2px 8px;background:#000;color:#fff;font:bold 18px sans-serif}</style>${tiles}`
      await window.loadURL(`data:text/html;base64,${Buffer.from(page).toString('base64')}`)
      const { results, height } = settled.parse(await run(window, settle))
      const open = photos.filter((_, index) => results[index])
      if (!open.length) return { photos: [] }
      const image = await window.webContents.capturePage({ x: 0, y: 0, width: 960, height: Math.min(900, height) }, { stayHidden: true }).catch(() => undefined)
      return { photos: open, sheet: image && !image.isEmpty() ? image.resize({ width: 960 }).toJPEG(75).toString('base64') : undefined }
    }) : Promise.resolve({ photos: [] }),
  }
}
