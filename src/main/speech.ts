import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync } from 'node:fs'
import { readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { createGunzip } from 'node:zlib'
import { findPack, speechPacks, type SpeechData, type SpeechStates } from '@shared/speech'
import catalog from '@shared/speech-packs.json'
import { errorText, log } from './log'

type File = { id: string; name: string; size: number; sha256: string }
type Load = typeof fetch

/** The language packs for dictation on this computer. */
export function createSpeech(folder: string, onChange: (states: SpeechStates) => void, load: Load = fetch) {
  const path = (id: string) => join(folder, id)
  const isComplete = (id: string) => [id, ...catalog.helpers.map((helper) => helper.id)].every((file) => existsSync(path(file)))

  let states: SpeechStates = Object.fromEntries(speechPacks.filter(({ id }) => isComplete(id)).map(({ id }) => [id, { state: 'ready' }]))
  const running = new Map<string, AbortController>()
  let helpers: Promise<unknown> | undefined

  const set = (id: string, state: SpeechStates[string]) => {
    const { [id]: _, ...rest } = states
    states = state ? { ...rest, [id]: state } : rest
    onChange(states)
  }

  async function fetchFile({ id, name, sha256 }: File, onReceive?: (received: number) => void, signal?: AbortSignal) {
    if (existsSync(path(id))) return
    const response = await load(catalog.address + name, { signal })
    if (!response.ok || !response.body) throw new Error(`Status ${response.status}`)
    const hash = createHash('sha256')
    let received = 0
    // The name only appears once the file is whole and is the one that was expected.
    const partial = `${path(id)}.part`
    try {
      await pipeline(
        Readable.fromWeb(response.body as ReadableStream),
        async function* (chunks: AsyncIterable<Buffer>) {
          for await (const chunk of chunks) {
            hash.update(chunk)
            onReceive?.((received += chunk.length))
            yield chunk
          }
        },
        createGunzip(), createWriteStream(partial), { signal },
      )
      if (hash.digest('hex') !== sha256) throw new Error('Unexpected content')
      await rename(partial, path(id))
    } catch (error) {
      await rm(partial, { force: true })
      throw error
    }
  }

  return {
    get states() {
      return states
    },

    async download(id: string) {
      const pack = findPack(id)
      if (!pack || running.has(id) || states[id]?.state === 'ready') return
      const abort = new AbortController()
      running.set(id, abort)
      set(id, { state: 'loading', received: 0 })
      let shownAt = 0
      try {
        mkdirSync(folder, { recursive: true })
        helpers ??= Promise.all(catalog.helpers.map((helper) => fetchFile(helper)))
        await Promise.all([
          helpers,
          fetchFile(pack, (received) => {
            if (Date.now() - shownAt < 100) return
            shownAt = Date.now()
            set(id, { state: 'loading', received })
          }, abort.signal),
        ])
        set(id, { state: 'ready' })
      } catch (error) {
        if (!abort.signal.aborted) log(`The language pack ${id} couldn’t be downloaded. ${errorText(error)}`)
        helpers = undefined
        set(id, abort.signal.aborted ? undefined : { state: 'failed' })
      } finally {
        running.delete(id)
      }
    },

    cancel: (id: string) => running.get(id)?.abort(),

    async remove(id: string) {
      if (!findPack(id) || states[id]?.state !== 'ready') return
      set(id, undefined)
      await rm(path(id), { force: true })
      if (Object.keys(states).length) return
      helpers = undefined
      await rm(folder, { recursive: true, force: true })
    },

    async read(id: string): Promise<SpeechData> {
      if (states[id]?.state !== 'ready') throw new Error('Not downloaded')
      const [model, vad, lid] = await Promise.all([id, 'silero_vad', 'tinylid'].map((file) => readFile(path(file))))
      if (!model || !vad || !lid) throw new Error('Not downloaded')
      return { model, vad, lid }
    },

    close: () => running.forEach((abort) => abort.abort()),
  }
}
