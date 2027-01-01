import type { NewFile } from '@shared/types'
import { api } from '../api'

export type Picture = NewFile['images'][number]

const maxSide = 2048
/** The providers refuse pictures above 5 MB. */
const maxBytes = 4_500_000

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Couldn’t prepare the image for upload.'))), type, quality))

export async function encode(canvas: HTMLCanvasElement): Promise<Picture> {
  const png = await toBlob(canvas, 'image/png')
  if (png.size <= maxBytes) return { type: 'png', data: new Uint8Array(await png.arrayBuffer()) }
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.88)
  return { type: 'jpeg', data: new Uint8Array(await jpeg.arrayBuffer()) }
}

async function decode(data: Uint8Array<ArrayBuffer>, extension: string) {
  try {
    return await createImageBitmap(new Blob([data]))
  } catch {
    // The browser can't read every format, such as photos from an iPhone. The system may.
    const converted = await api.convertImage(data, extension)
    if (!converted) throw new Error('Couldn’t open the image.')
    return createImageBitmap(new Blob([new Uint8Array(converted)]))
  }
}

export async function readPicture(data: Uint8Array<ArrayBuffer>, extension: string) {
  const bitmap = await decode(data, extension)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Couldn’t open the image.')
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return { picture: await encode(canvas), ...size }
}
