import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { languageName, packOf, speechPacks, spokenLanguages, type SpeechStates } from '@shared/speech'
import { expect, test, vi } from 'vitest'
import { createSpeech } from '../src/main/speech'
import { createTranscript } from '../src/renderer/src/speech/transcript'

const words = (text: string) => text.split(' ').map((word) => ({ text: word }))

test('words that can still change stay apart from the final ones', () => {
  const transcript = createTranscript()
  expect(transcript.add([{ type: 'partial', open: words('Открой файл'), tail: words('на') }])).toEqual({ final: '', open: 'Открой файл на' })
  expect(transcript.add([{ type: 'eou' }])).toBeUndefined()
  expect(transcript.add([{ type: 'commit', words: words('Открой файл настроек.') }, { type: 'partial', open: words('И'), tail: [] }]))
    .toEqual({ final: 'Открой файл настроек.', open: ' И' })
  expect(transcript.add([{ type: 'commit', words: [{ text: ',', join: true }, { text: 'да...' }] }], true)).toEqual({ final: ', да', open: '' })
})

test('languages have readable names, and a variant is not listened for', () => {
  expect(packOf('uk')?.id).toBe('en-ru-uk')
  expect(languageName('uk')).toBe('Ukrainian')
  expect(languageName('uz-Cyrl')).toBe('Uzbek (Cyrillic)')
  expect(spokenLanguages(['ja', 'ja-Hira', 'uz-Latn', 'uz-Cyrl'])).toEqual(['ja', 'uz-Latn'])
  for (const language of speechPacks.flatMap((pack) => pack.languages)) expect(languageName(language)).not.toBe(language)
})

// The checksums in the catalog are those of the real files, so the test puts its own in their place.
const contents = vi.hoisted(() => (name: string) => `contents of ${name}`)
vi.mock('@shared/speech-packs.json', async (original) => {
  const { default: catalog } = await original<{ default: typeof import('../src/shared/speech-packs.json') }>()
  const sign = <File extends { name: string }>(file: File) => ({ ...file, sha256: createHash('sha256').update(gzipSync(contents(file.name))).digest('hex') })
  return { default: { ...catalog, helpers: catalog.helpers.map(sign), packs: catalog.packs.map(sign) } }
})

function setup(serve: (name: string) => Uint8Array<ArrayBuffer> | undefined) {
  const folder = join(mkdtempSync(join(tmpdir(), 'pak-chat-')), 'speech')
  const seen: SpeechStates[] = []
  const load = (async (url: string) => {
    const data = serve(url.split('/').pop() ?? '')
    return new Response(data, { status: data ? 200 : 404 })
  }) as typeof fetch
  return { folder, seen, open: () => createSpeech(folder, (states) => seen.push(states), load) }
}
const real = (name: string) => new Uint8Array(gzipSync(contents(name)))

test('a pack is downloaded, found again, and leaves nothing behind when it is deleted', async () => {
  const { folder, seen, open } = setup(real)
  await open().download('en-ru-uk')
  expect(seen[0]).toEqual({ 'en-ru-uk': { state: 'loading', received: 0 } })
  const speech = open()
  expect(speech.states).toEqual({ 'en-ru-uk': { state: 'ready' } })
  expect(Buffer.from((await speech.read('en-ru-uk')).model).toString()).toBe(contents('en-ru-uk.tzf.gz'))

  await speech.download('fr-de')
  await speech.remove('en-ru-uk')
  expect(speech.states).toEqual({ 'fr-de': { state: 'ready' } })
  expect(readFileSync(join(folder, 'tinylid'), 'utf8')).toBe(contents('tinylid.bin.gz'))
  await speech.remove('fr-de')
  expect(existsSync(folder)).toBe(false)
  await expect(speech.read('fr-de')).rejects.toThrow()
})

test('a broken or changed download is not kept and can be tried again', async () => {
  let isBroken = true
  const { folder, open } = setup((name) => (name.startsWith('fr') ? undefined : isBroken && name.startsWith('en-ru') ? new Uint8Array(gzipSync('something else')) : real(name)))
  const speech = open()
  await Promise.all([speech.download('en-ru-uk'), speech.download('fr-de')])
  expect(speech.states).toEqual({ 'en-ru-uk': { state: 'failed' }, 'fr-de': { state: 'failed' } })
  expect(existsSync(join(folder, 'en-ru-uk'))).toBe(false)
  isBroken = false
  await speech.download('en-ru-uk')
  expect(speech.states['en-ru-uk']).toEqual({ state: 'ready' })
})
