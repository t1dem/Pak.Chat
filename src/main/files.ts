import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { FileRef, KeptFile, NewFile } from '@shared/types'

/** Attachments on disk: a folder per file with its extracted text and pictures. */
export function createFiles(folder: string) {
  const path = (id: string, name: string) => {
    // Both come from a URL when the interface asks for a picture.
    if (!/^[\w-]+$/.test(id) || !/^[\w-]+\.\w+$/.test(name)) throw new Error('Invalid file name')
    return join(folder, id, name)
  }

  return {
    folder,
    path,
    /** Takes a file from its path, which costs no space on the same disk, or from its content. */
    async keep(name: string, source: string | Uint8Array): Promise<KeptFile> {
      if (typeof source === 'string' && !(await stat(source)).isFile()) throw new Error('Not a file')
      const id = randomUUID()
      const original = `original${/^\.\w+$/.exec(extname(name).toLowerCase())?.[0] ?? '.bin'}`
      await mkdir(join(folder, id), { recursive: true })
      if (typeof source === 'string') await copyFile(source, path(id, original), constants.COPYFILE_FICLONE)
      else await writeFile(path(id, original), source)
      return { id, original }
    },
    /** Where the model finds a file that it looks into itself. */
    diskPath: (file: FileRef) => (file.kind === 'file' && file.original ? path(file.id, file.original) : undefined),
    async add(file: NewFile): Promise<FileRef> {
      const id = file.kept?.id ?? randomUUID()
      await mkdir(join(folder, id), { recursive: true })
      const images = file.images.map((image, index) => ({ ...image, name: `${index + 1}.${image.type}` }))
      await Promise.all([
        ...images.map((image) => writeFile(path(id, image.name), image.data)),
        file.text && writeFile(path(id, 'text.txt'), file.text),
        file.original && writeFile(path(id, 'original.bin'), file.original),
      ])
      return {
        id, name: file.name, kind: file.kind, size: file.size, images: images.map((image) => image.name),
        textLength: file.text.length, original: file.kept?.original ?? (file.original && 'original.bin'),
      }
    },
    text: (file: FileRef) => (file.textLength ? readFile(path(file.id, 'text.txt'), 'utf8') : Promise.resolve('')),
    original: (file: FileRef) => (file.original ? readFile(path(file.id, file.original)) : Promise.resolve(undefined)),
    images: (file: FileRef) =>
      Promise.all(file.images.map(async (name) => ({
        mediaType: name.endsWith('.png') ? 'image/png' as const : 'image/jpeg' as const,
        data: (await readFile(path(file.id, name))).toString('base64'),
      }))),
    async removeUnused(used: Set<string>) {
      const stored = await readdir(folder).catch(() => [])
      await Promise.all(stored.filter((id) => !used.has(id)).map((id) => rm(join(folder, id), { recursive: true, force: true })))
    },
  }
}

export type Files = ReturnType<typeof createFiles>
export type EncodedImage = Awaited<ReturnType<Files['images']>>[number]
