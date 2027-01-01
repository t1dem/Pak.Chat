import { spokenLanguages, speechPacks } from '@shared/speech'
import type { EditorView } from '@codemirror/view'
import { create } from 'zustand'
import { api } from '../api'
import { useStore } from '../store'
import { beginDictation, endDictation, writeDictation } from './field'
import { openMicrophone } from './microphone'
import type { RecognizerAnswer, RecognizerRequest } from './recognizer.worker'

export type DictationProblem = 'denied' | 'missing' | 'silent' | 'failed'
type State = {
  phase: 'off' | 'listening' | 'finishing'
  problem?: DictationProblem
}

export const useDictation = create<State>(() => ({ phase: 'off' }))
const { setState: set, getState: get } = useDictation

/** How loud it is right now, from 0 to 1. It changes too often for the state of the interface. */
export const voice = { level: 0 }

type Session = {
  ask: (request: RecognizerRequest, move?: Transferable[]) => void
  isListening: () => boolean
  /** Closes the microphone. */
  close: () => void
  end: (isDone: boolean) => void
  ended: Promise<boolean>
}
let session: Session | undefined

/** The languages that can be dictated with the packs on this computer. */
export const dictationLanguages = (speech = useStore.getState().speech) =>
  speechPacks.filter((pack) => speech[pack.id]?.state === 'ready').flatMap((pack) => pack.languages)

/** The language the user has chosen, unless its pack is gone. */
export const chosenLanguage = ({ settings, speech } = useStore.getState()) =>
  dictationLanguages(speech).find((language) => language === settings.dictationLanguage)

function firstLanguage(languages: string[]) {
  const { settings, systemLanguages } = useStore.getState()
  const wanted = [settings.dictatedLast, ...systemLanguages.map((language) => language.split('-')[0])]
  return wanted.find((language) => language && languages.includes(language)) ?? languages[0]
}

const secondsOfSilence = 3

export async function startDictation(view: EditorView) {
  if (session) return
  const languages = dictationLanguages()
  const chosen = chosenLanguage()
  const language = chosen ?? firstLanguage(languages)
  if (!language) return useStore.setState({ dialog: 'settings', settingsPage: 'dictation' })

  const worker = new Worker(new URL('./recognizer.worker.ts', import.meta.url), { type: 'module' })
  const ending = Promise.withResolvers<boolean>()
  let microphone: Awaited<ReturnType<typeof openMicrophone>> | undefined
  const close = () => {
    microphone?.close()
    microphone = undefined
  }
  const current: Session = {
    ask: (request, move = []) => worker.postMessage(request, move),
    isListening: () => microphone !== undefined,
    close,
    end(isDone) {
      if (session !== current) return
      session = undefined
      close()
      worker.terminate()
      endDictation(view)
      set({ phase: 'off' })
      ending.resolve(isDone)
    },
    ended: ending.promise,
  }
  session = current
  voice.level = 0
  set({ phase: 'listening', problem: undefined })
  const fail = (problem: DictationProblem) => {
    if (session !== current) return
    set({ problem })
    current.end(false)
  }

  worker.onerror = () => fail('failed')
  worker.onmessage = ({ data }: MessageEvent<RecognizerAnswer>) => {
    if (session !== current) return
    switch (data.type) {
      case 'need':
        return void api.readSpeech(data.id).then(
          (pack) => session === current && current.ask({ type: 'pack', id: data.id, data: pack }, [pack.model.buffer, pack.vad.buffer, pack.lid.buffer]),
          () => fail('failed'),
        )
      case 'text': return writeDictation(view, data, data.isReset)
      case 'language':
        return void (data.language !== useStore.getState().settings.dictatedLast && api.updatePreferences({ dictatedLast: data.language }))
      case 'done': return current.end(true)
    }
  }
  beginDictation(view)
  view.focus()

  if (!(await api.askForMicrophone())) return fail('denied')
  if (session !== current) return
  current.ask({ type: 'start', language, candidates: chosen ? [] : spokenLanguages(languages) })
  let silence = 0
  try {
    const opened = await openMicrophone((sound) => {
      if (session !== current || !microphone) return
      const peak = sound.reduce((most, value) => Math.max(most, Math.abs(value)), 0)
      // A microphone that is switched off sends nothing but zeros. A quiet room never does.
      silence = peak ? 0 : silence + sound.length
      if (silence > secondsOfSilence * 16_000) return fail('silent')
      // From the hum of a room, at -50 dB, to a loud voice.
      voice.level = Math.min(1, Math.max(0, (20 * Math.log10(peak || 1e-9) + 50) / 42))
      current.ask({ type: 'sound', sound }, [sound.buffer])
    })
    if (session === current && get().phase === 'listening') microphone = opened
    else opened.close()
  } catch (error) {
    fail(error instanceof DOMException && error.name === 'NotAllowedError' ? 'denied' : error instanceof DOMException && error.name === 'NotFoundError' ? 'missing' : 'failed')
  }
}

/** Writes the last words down. Answers whether everything that was said is in the field. */
export function finishDictation() {
  if (!session) return Promise.resolve(true)
  const { ended } = session
  // Nothing was said before the microphone was open.
  if (get().phase === 'listening' && !session.isListening()) session.end(true)
  else if (get().phase === 'listening') {
    set({ phase: 'finishing' })
    session.close()
    session.ask({ type: 'finish' })
  }
  return ended
}

/** Ends at once and leaves the text as it is, because the field is about to show something else. */
export const stopDictation = () => session?.end(false)

export const forgetProblem = () => set({ problem: undefined })
