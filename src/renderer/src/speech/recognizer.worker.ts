// Turns sound into text with TinyASR. It is ended after every dictation, which gives its 100 MB back.
import { packOf, type SpeechData } from '@shared/speech'
import init from './tinyasr.wasm?init'
import { createTranscript, type SpeechEvent, type TextChange } from './transcript'

export type RecognizerRequest =
  /** `language` is where to start. `candidates` are the languages to listen for, or none if the user has chosen. */
  | { type: 'start'; language: string; candidates: string[] }
  | { type: 'pack'; id: string; data: SpeechData }
  | { type: 'sound'; sound: Float32Array }
  | { type: 'finish' }
export type RecognizerAnswer =
  /** Asks for a language pack. */
  | { type: 'need'; id: string }
  /** `isReset`: the text replaces everything so far. */
  | ({ type: 'text'; isReset: boolean } & TextChange)
  /** The language was found out for sure. */
  | { type: 'language'; language: string }
  | { type: 'done' }

type Program = {
  memory: WebAssembly.Memory
  tinyasr_alloc: (size: number) => number
  tinyasr_dealloc: (pointer: number, size: number) => void
  tinyasr_clock: () => number
  tinyasr_load: (model: number, modelSize: number, vad: number, vadSize: number, error: number, errorSize: number) => number
  tinyasr_session_new: (models: number, language: number, clock: number, beam: number, lowCpu: number, error: number, errorSize: number) => number
  tinyasr_session_push: (session: number, sound: number, length: number) => number
  tinyasr_session_finish: (session: number) => number
  tinyasr_session_free: (session: number) => void
  tinylid_load: (model: number, size: number) => number
  tinylid_set_vad: (model: number, vad: number, size: number) => number
  tinylid_speech: (model: number, sound: number, length: number, out: number) => bigint
  tinylid_detect: (model: number, sound: number, length: number, candidates: number, out: number, outSize: number, probability: number) => number
}

const rate = 16_000
/** Seconds of speech after which the language is checked, and how sure the answer has to be. More speech makes better answers. */
const checks = [[1, 0.85], [2, 0.75], [5, 0.6], [10, 0.6], [20, 0.6]] as const
/** Another language can rewrite what was said so far, but not without end. */
const memorySeconds = 30

const answer = (message: RecognizerAnswer) => postMessage(message)
const program = init({ env: { now: () => performance.now() / 1000 } }).then(({ exports }) => exports as unknown as Program)

const errorSize = 512
const packs = new Map<string, (data: SpeechData) => void>()
/** The loaded packs, and the model that tells languages apart. */
const models = new Map<string, number>()
let detector = 0

let language = ''
let candidates: string[] = []
let session = 0
let transcript = createTranscript()
let heard = new Float32Array(memorySeconds * rate)
let heardLength = 0
let isForgotten = false
let check = 0
let checkAt: number = checks[0][0] * rate
let isConfirmed = false

/** Lends the program a piece of memory with these bytes in it. */
function lend<Result>(asr: Program, bytes: Uint8Array, use: (pointer: number) => Result) {
  const pointer = asr.tinyasr_alloc(bytes.length)
  new Uint8Array(asr.memory.buffer, pointer, bytes.length).set(bytes)
  const result = use(pointer)
  asr.tinyasr_dealloc(pointer, bytes.length)
  return result
}
const bytesOf = (sound: Float32Array) => new Uint8Array(sound.buffer, sound.byteOffset, sound.byteLength)
const lendText = <Result>(asr: Program, text: string, use: (pointer: number) => Result) => lend(asr, new TextEncoder().encode(`${text}\0`), use)
function readText(asr: Program, pointer: number) {
  const memory = new Uint8Array(asr.memory.buffer)
  return new TextDecoder().decode(memory.slice(pointer, memory.indexOf(0, pointer)))
}
/** The program answers with nothing and writes the reason down. */
const orThrow = (asr: Program, make: (error: number) => number) => lend(asr, new Uint8Array(errorSize), (error) => {
  const made = make(error)
  if (!made) throw new Error(readText(asr, error))
  return made
})

async function modelFor(asr: Program, wanted: string) {
  const id = packOf(wanted)?.id ?? ''
  const loaded = models.get(id)
  if (loaded) return loaded
  const data = await new Promise<SpeechData>((resolve) => {
    packs.set(id, resolve)
    answer({ type: 'need', id })
  })
  const model = lend(asr, data.vad, (vad) => {
    if (!detector && candidates.length > 1) {
      detector = lend(asr, data.lid, (lid) => asr.tinylid_load(lid, data.lid.length))
      asr.tinylid_set_vad(detector, vad, data.vad.length)
    }
    return lend(asr, data.model, (bytes) => orThrow(asr, (error) => asr.tinyasr_load(bytes, data.model.length, vad, data.vad.length, error, errorSize)))
  })
  models.set(id, model)
  return model
}

async function open(asr: Program, wanted: string) {
  const model = await modelFor(asr, wanted)
  language = wanted
  // The mode that saves work is off: after a pause it often loses the first word.
  session = lendText(asr, wanted, (name) => orThrow(asr, (error) => asr.tinyasr_session_new(model, name, asr.tinyasr_clock(), 0, 0, error, errorSize)))
}

const push = (asr: Program, sound: Float32Array) =>
  JSON.parse(lend(asr, bytesOf(sound), (pointer) => readText(asr, asr.tinyasr_session_push(session, pointer, sound.length)))) as SpeechEvent[]

/** Goes on in another language, and writes down in it again what was said so far. */
async function change(asr: Program, wanted: string) {
  if (wanted === language) return
  asr.tinyasr_session_free(session)
  await open(asr, wanted)
  transcript = createTranscript()
  const events = push(asr, heard.subarray(0, heardLength))
  answer({ type: 'text', isReset: true, final: '', open: '', ...transcript.add(events) })
}

function show(events: SpeechEvent[], isEnd = false) {
  const text = transcript.add(events, isEnd)
  if (text) answer({ type: 'text', isReset: false, ...text })
}

/** The language of what was said so far, and how sure that is. */
function detect(asr: Program) {
  const sound = heard.subarray(0, heardLength)
  return lend(asr, bytesOf(sound), (pointer) => lend(asr, new Uint8Array(sound.byteLength), (speech) => {
    const seconds = Number(asr.tinylid_speech(detector, pointer, sound.length, speech)) / rate
    const find = () => lendText(asr, candidates.join(), (list) => lend(asr, new Uint8Array(36), (out) => {
      if (asr.tinylid_detect(detector, pointer, sound.length, list, out, 32, out + 32) !== 1) return
      return { language: readText(asr, out), probability: new DataView(asr.memory.buffer).getFloat32(out + 32, true) }
    }))
    return { seconds, find }
  }))
}

async function checkLanguage(asr: Program) {
  const next = checks[check]
  if (!detector || !next || heardLength < checkAt) return
  const [needed, sure] = next
  const { seconds, find } = detect(asr)
  if (seconds < needed) return void (checkAt = heardLength + Math.max(0.2, needed - seconds) * rate)
  check++
  checkAt = heardLength
  const found = find()
  if (!found || found.probability < sure) return
  // A language that was sure once only gives way to a much surer one.
  if (found.language !== language && isConfirmed && found.probability < 0.8) return
  isConfirmed = true
  await change(asr, found.language)
  answer({ type: 'language', language })
}

/** A short phrase ends before the first check could be sure. */
async function checkAtEnd(asr: Program) {
  if (!detector || isConfirmed || isForgotten) return
  const { seconds, find } = detect(asr)
  const found = seconds >= 0.5 ? find() : undefined
  if (!found || found.probability < 0.4) return
  await change(asr, found.language)
  if (found.probability >= 0.6) answer({ type: 'language', language })
}

async function handle(request: RecognizerRequest) {
  const asr = await program
  switch (request.type) {
    case 'start':
      candidates = request.candidates
      return open(asr, request.language)
    case 'sound': {
      const { sound } = request
      if (heardLength + sound.length > heard.length) isForgotten = true
      if (!isForgotten) {
        heard.set(sound, heardLength)
        heardLength += sound.length
      }
      show(push(asr, sound))
      return isForgotten ? undefined : checkLanguage(asr)
    }
    case 'finish':
      await checkAtEnd(asr)
      show(JSON.parse(readText(asr, asr.tinyasr_session_finish(session))) as SpeechEvent[], true)
      return answer({ type: 'done' })
  }
}

let queue = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<RecognizerRequest>) => {
  // The work in the queue waits for it.
  if (data.type === 'pack') return packs.get(data.id)?.(data.data)
  queue = queue.then(() => handle(data)).catch((error: unknown) => {
    // Reaches the page as an error of this worker, which ends it.
    setTimeout(() => { throw error })
  })
}
