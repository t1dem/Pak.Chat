import { getDocument, GlobalWorkerOptions, OPS, type PDFPageProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { encode, type Picture } from './picture'

GlobalWorkerOptions.workerSrc = worker

const pictureLimit = 10
const imageOperations = new Set<number>([
  OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObjectGroup, OPS.shadingFill,
])
const fillOperations = new Set<unknown>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke])
/** Lines under headings and table borders take fewer shapes than a chart. */
const chartShapes = 40

async function readText(page: PDFPageProxy) {
  const { items } = await page.getTextContent()
  return items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('').trim()
}

/** True for red or blue, false for black, white and greys. */
function isColourful(hex: unknown) {
  const channels = typeof hex === 'string' ? hex.match(/[0-9a-f]{2}/gi)?.map((channel) => Number.parseInt(channel, 16)) : undefined
  return !!channels && Math.max(...channels) - Math.min(...channels) > 40
}

async function hasGraphics(page: PDFPageProxy) {
  const { fnArray, argsArray } = await page.getOperatorList()
  let shapes = 0
  let colouredShapes = 0
  let fill: unknown
  for (const [index, operation] of fnArray.entries()) {
    const values: unknown[] = argsArray[index] ?? []
    if (imageOperations.has(operation)) return true
    if (operation === OPS.setFillRGBColor) fill = values[0]
    if (operation !== OPS.constructPath) continue
    if (fillOperations.has(values[0]) && isColourful(fill)) colouredShapes++
    if (++shapes > chartShapes || colouredShapes > 1) return true
  }
  return false
}

async function draw(page: PDFPageProxy) {
  const size = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: Math.min(4, 1800 / Math.max(size.width, size.height)) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvas, viewport, background: 'white' }).promise
  return encode(canvas)
}

/** The text of every page, and pictures of the pages that text alone can't describe. */
export async function readPdf(data: Uint8Array) {
  const task = getDocument({ data })
  const document = await task.promise
  try {
    const pages: { page: PDFPageProxy; text: string }[] = []
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number)
      pages.push({ page, text: await readText(page) })
    }
    const scanned = pages.filter(({ text }) => !text)
    // The model picks the pages it needs from the file itself.
    if (scanned.length > pictureLimit) throw new Error('Too many scanned pages')
    // Scanned pages come first, because nothing else describes them.
    const drawn = new Set(scanned)
    for (const item of pages) {
      if (drawn.size >= pictureLimit) break
      if (item.text && (await hasGraphics(item.page))) drawn.add(item)
    }
    const images: Picture[] = []
    const texts: string[] = []
    for (const item of pages) {
      const isDrawn = drawn.has(item)
      if (isDrawn) images.push(await draw(item.page))
      texts.push([`[Page ${item.page.pageNumber}${isDrawn ? `, shown in image ${images.length}` : ''}]`, item.text].filter(Boolean).join('\n'))
      item.page.cleanup()
    }
    return { text: texts.join('\n\n'), images }
  } finally {
    await task.destroy()
  }
}
