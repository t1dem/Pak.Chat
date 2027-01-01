import type { NewFile } from '@shared/types'
import type { Picture } from './picture'
import { extensionOf, kindOf, needsOriginal } from './kinds'
import { readPicture } from './picture'
import { readSheetText } from './sheets'

/** Larger files go to the model as they are. */
const sizeLimit = 32 * 1024 * 1024
const textLimit = 2_000_000
const pictureLimit = 10
/** Smaller pictures on a slide are logos and icons. */
const smallestSide = 120

/** Its message tells the user why a file can't be attached. */
export class FileError extends Error {}

const images = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'heic', 'heif', 'tif', 'tiff', 'ico'])
const sheets = new Set(['xlsx', 'xlsm', 'xlsb', 'xls', 'ods'])

function readPlain(data: Uint8Array) {
  const [first, second] = data
  const encoding = first === 0xff && second === 0xfe ? 'utf-16le' : first === 0xfe && second === 0xff ? 'utf-16be' : 'utf-8'
  const text = new TextDecoder(encoding, { fatal: true }).decode(data)
  if (text.includes('\0')) throw new Error('Binary')
  return text
}

async function readSlides(data: Uint8Array) {
  const { readPptx } = await import('./office')
  const { text, pictures } = readPptx(data)
  const found: Picture[] = []
  const notes: string[] = []
  const seen = new Set<string>()
  for (const { slide, name, data: bytes } of pictures) {
    if (found.length >= pictureLimit || seen.has(name)) continue
    seen.add(name)
    // Drawings in old Windows formats can't be shown, and the rest of the slides can.
    const image = await readPicture(new Uint8Array(bytes), extensionOf(name)).catch(() => undefined)
    if (!image || Math.min(image.width, image.height) < smallestSide) continue
    found.push(image.picture)
    notes.push(`[Image ${found.length} is on slide ${slide}]`)
  }
  return { text: [text, ...notes].join('\n'), images: found }
}

async function readContent(data: Uint8Array<ArrayBuffer>, name: string): Promise<{ text: string; images: Picture[] }> {
  const extension = extensionOf(name)
  const text = (value: string) => ({ text: value, images: [] })
  if (images.has(extension)) return { text: '', images: [(await readPicture(data, extension)).picture] }
  if (extension === 'pdf') return (await import('./pdf')).readPdf(data)
  if (extension === 'pptx') return readSlides(data)
  if (extension === 'docx') return text((await import('./office')).readDocx(data))
  if (extension === 'odt') return text((await import('./office')).readOdt(data))
  if (extension === 'rtf') return text((await import('./rtf')).readRtf(new TextDecoder('windows-1252').decode(data)))
  if (sheets.has(extension)) return text(await readSheetText(data))
  return text(readPlain(data))
}

/** The model looks into this file itself. */
async function keep(file: File, name: string): Promise<NewFile> {
  const kept = await window.bridge.keepFile(file).catch(() => {
    throw new FileError('It can’t be opened. To attach a folder, compress it first.')
  })
  return { name, kind: 'file', size: file.size, text: '', images: [], kept }
}

/** Reads a file into what a model can use: its text and its pictures. What the app can't read, it only keeps. */
export async function readFile(file: File): Promise<NewFile> {
  const name = file.name.replaceAll('\n', ' ')
  const extension = extensionOf(name)
  const isImage = images.has(extension)
  if (!file.size) throw new FileError('It is empty.')
  if (file.size > sizeLimit || ['video', 'audio', 'none'].includes(kindOf(name).view)) return keep(file, name)
  const data = await file.arrayBuffer().catch(() => {
    throw new FileError('It can’t be opened. To attach a folder, compress it first.')
  })
  // Reading a PDF takes its data away.
  const original = needsOriginal(name) ? new Uint8Array(data.slice()) : undefined
  // It may be damaged, protected with a password, or hold only what the app doesn't look for, such as pictures in Word.
  const content = await readContent(new Uint8Array(data), name).catch(() => undefined)
  const isFound = content && (content.text.trim() || content.images.length)
  if (!isFound || content.text.length > textLimit) return keep(file, name)
  return { name, kind: isImage ? 'image' : 'document', size: file.size, original, ...content }
}
