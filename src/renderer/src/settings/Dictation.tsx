import { isSuggested, packName, type SpeechPack, speechPacks } from '@shared/speech'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api'
import { LanguageMenu, useDictationLanguage } from '../speech/LanguageMenu'
import { useStore } from '../store'
import { Button, SureButton } from '../ui/kit'
import { Group, Row } from './parts'

const megabytes = (size: number) => Math.round(size / 1e6)

function PackRow({ pack }: { pack: SpeechPack }) {
  const state = useStore(({ speech }) => speech[pack.id])
  const name = packName(pack)
  const download = (text: string) => <Button aria-label={`${text} ${name}`} onClick={() => api.downloadSpeech(pack.id)}>{text}</Button>
  switch (state?.state) {
    case 'ready':
      return <Row name={name} text={`${megabytes(pack.size)} MB · Downloaded`}><SureButton className="min-w-18" aria-label={`Delete ${name}`} onSure={() => api.removeSpeech(pack.id)}>Delete</SureButton></Row>
    case 'loading':
      return (
        <Row
          name={name}
          text={(
            <>
              <span className="tabular-nums">{megabytes(state.received)} of {megabytes(pack.size)} MB</span>
              <span className="mt-1.5 mb-1 block h-1 overflow-hidden rounded-full bg-press">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${(state.received / pack.size) * 100}%` }} />
              </span>
            </>
          )}
        >
          <Button onClick={() => api.cancelSpeechDownload(pack.id)}>Cancel</Button>
        </Row>
      )
    case 'failed':
      return <Row name={name} text={<span className="text-warning">It couldn’t be downloaded. Check your connection.</span>}>{download('Try again')}</Row>
    default:
      return <Row name={name} text={`${megabytes(pack.size)} MB`}>{download('Download')}</Row>
  }
}

function LanguageRow() {
  const { isDetected, name, hasChoice } = useDictationLanguage()
  if (!hasChoice) return
  return (
    <Group>
      <Row name="Language you speak" text={isDetected ? 'Found out from the first words.' : 'Everything is written down in this language.'}>
        <LanguageMenu
          trigger={<Button aria-label="Language you speak" className="flex items-center gap-1.5 pr-2!">{name}<ChevronDown size={14} className="text-muted" /></Button>}
        />
      </Row>
    </Group>
  )
}

export function Dictation() {
  // Worked out once, so that no row jumps away from the pointer after a click.
  const [[first, others]] = useState(() => {
    const { speech, systemLanguages } = useStore.getState()
    const isFirst = (pack: SpeechPack) => speech[pack.id] !== undefined || isSuggested(pack, systemLanguages)
    return [speechPacks.filter(isFirst), speechPacks.filter((pack) => !isFirst(pack))] as const
  })
  return (
    <>
      <p className="px-3.5 text-muted">
        Click the microphone next to the message and speak. TinyASR, a model by Telegram, writes along on this computer, and the sound never leaves it. Each language needs a download.
      </p>
      <LanguageRow />
      {[first, others].filter((packs) => packs.length).map((packs, index) => (
        <Group key={index}>{packs.map((pack) => <PackRow key={pack.id} pack={pack} />)}</Group>
      ))}
    </>
  )
}
