import type { PDFDocumentProxy } from 'pdfjs-dist'

/** Draws an original file into an element. What it returns ends the drawing. */
export type Draw = (data: Uint8Array<ArrayBuffer>, place: HTMLElement) => Promise<() => void>

const paper = 'relative mx-auto bg-white shadow-float'

/** Every page gets its size at once and is drawn when it comes near, so a long document opens as fast as a short one. */
export const drawPdf: Draw = async (data, place) => {
  const { getDocument, GlobalWorkerOptions, TextLayer } = await import('pdfjs-dist')
  GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const task = getDocument({ data })
  const pdf: PDFDocumentProxy = await task.promise
  const drawPage = async (sheet: HTMLElement) => {
    const page = await pdf.getPage(Number(sheet.dataset.page))
    const viewport = page.getViewport({ scale: sheet.clientWidth / page.getViewport({ scale: 1 }).width })
    sheet.style.height = `${viewport.height}px`
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width * devicePixelRatio)
    canvas.height = Math.round(viewport.height * devicePixelRatio)
    canvas.className = 'block size-full'
    const words = document.createElement('div')
    words.className = 'pdf-text'
    words.style.setProperty('--total-scale-factor', String(viewport.scale))
    sheet.replaceChildren(canvas, words)
    await page.render({ canvas, viewport, transform: [devicePixelRatio, 0, 0, devicePixelRatio, 0, 0] }).promise
    await new TextLayer({ textContentSource: page.streamTextContent(), container: words, viewport }).render()
  }
  const observer = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting || !(target instanceof HTMLElement)) continue
      observer.unobserve(target)
      // Closing the window also ends the drawing of a page.
      drawPage(target).catch(() => {})
    }
  }, { root: place.parentElement, rootMargin: '800px' })
  const size = (await pdf.getPage(1)).getViewport({ scale: 1 })
  for (let number = 1; number <= pdf.numPages; number++) {
    const sheet = document.createElement('div')
    sheet.className = `${paper} mb-4 w-full max-w-[820px]`
    sheet.dataset.page = String(number)
    place.append(sheet)
    sheet.style.height = `${(sheet.clientWidth * size.height) / size.width}px`
    observer.observe(sheet)
  }
  return () => {
    observer.disconnect()
    void task.destroy()
  }
}

/** Keeps pages of a fixed size inside a narrower window. */
function fitWidth(place: HTMLElement, pages: HTMLElement, width: () => number) {
  const observer = new ResizeObserver(() => {
    pages.style.zoom = String(Math.min(1, place.clientWidth / width()))
  })
  observer.observe(place)
  return () => observer.disconnect()
}

export const drawWord: Draw = async (data, place) => {
  const { renderAsync } = await import('docx-preview')
  // The styles of the document and of the app would get in each other's way.
  const host = document.createElement('div')
  const root = host.attachShadow({ mode: 'open' })
  const styles = document.createElement('div')
  const pages = document.createElement('div')
  const own = document.createElement('style')
  own.textContent = `section.docx { margin: 0 auto 16px; background: #fff; color: #000; box-shadow: 0 0 0 .5px #0000001f, 0 2px 8px #0000001f; box-sizing: border-box; }
    /* Programs may leave out the size of the page: A4 with the usual margins then. */
    section.docx:where(:not([style*='width'])) { width: 595pt; } section.docx:where(:not([style*='padding'])) { padding: 72pt; }
    article { user-select: text; cursor: text; } a { cursor: pointer; }`
  root.append(styles, own, pages)
  place.append(host)
  // Other documents inside this one would come with their own HTML, and addresses of blobs are not allowed for fonts.
  await renderAsync(data, pages, styles, { inWrapper: false, renderAltChunks: false, useBase64URL: true })
  const sheets = [...pages.querySelectorAll<HTMLElement>('section')]
  if (!sheets.length) throw new Error('No pages')
  const width = Math.max(...sheets.map((sheet) => sheet.offsetWidth))
  return fitWidth(place, pages, () => width)
}

export const drawSlides: Draw = async (data, place) => {
  const { PptxViewer, RECOMMENDED_ZIP_LIMITS } = await import('@aiden0z/pptx-renderer')
  const viewer = await PptxViewer.open(data, place, {
    zipLimits: RECOMMENDED_ZIP_LIMITS, externalMedia: 'block', pdfjs: false, lazySlides: true, lazyMedia: true,
    scrollContainer: place.parentElement ?? undefined, listOptions: { windowed: true },
  })
  if (!viewer.slideCount) {
    viewer.destroy()
    throw new Error('No slides')
  }
  return () => viewer.destroy()
}
