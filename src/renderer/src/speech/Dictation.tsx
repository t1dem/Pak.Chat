import type { EditorView } from '@codemirror/view'
import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { api } from '../api'
import { Button, cx, IconButton, messageField, Spinner } from '../ui/kit'
import { Notice } from '../ui/Notice'
import { LanguageMenu, useDictationLanguage } from './LanguageMenu'
import { type DictationProblem as Problem, finishDictation, forgetProblem, startDictation, useDictation } from './session'
import { Wave } from './Wave'

const layer = '[grid-area:1/1] transition-[opacity,scale] duration-200'
const hidden = 'scale-50 opacity-0'
/** It can be clicked a little to the left of the circle too, where the microphone was. */
const stopSign = 'relative bg-accent! text-page! enabled:hover:opacity-85 before:absolute before:inset-y-0 before:-left-3.5 before:w-3.5'

/** The microphone, which turns into a stop sign in its place. The full head keeps it as heavy as the arrow beside it. */
const Sign = ({ isOn }: { isOn: boolean }) => (
  <span className="grid place-items-center">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" className={cx(layer, isOn && hidden)}>
      <rect x="8.4" y="2" width="7.2" height="12.4" rx="3.6" fill="currentColor" stroke="none" />
      <path d="M4.9 11.2a7.1 7.1 0 0 0 14.2 0M12 18.4v3" />
    </svg>
    <span className={cx(layer, 'size-2.5 rounded-[3px] bg-current', !isOn && hidden)} />
  </span>
)

/** While someone speaks, the button opens to the left and shows the voice. What was clicked to start also stops. */
export function DictationButton({ view }: { view: () => EditorView | undefined }) {
  const phase = useDictation((state) => state.phase)
  const isListening = phase === 'listening'
  const { name, hasChoice } = useDictationLanguage()
  const hasArrow = hasChoice && phase === 'off'
  return (
    <div className={cx('flex h-8 items-center rounded-full transition-colors duration-200', isListening && 'bg-accent/15')}>
      <div className={cx('overflow-hidden transition-[width] duration-250 ease-out', isListening ? 'w-20' : 'w-0')}>
        {isListening && <Wave className="h-8 w-20 text-accent" />}
      </div>
      {/* One shape for the microphone and its arrow. Without the arrow it shrinks to a circle. */}
      <div className={cx('relative h-8 rounded-full transition-[width] duration-200', hasArrow ? 'w-11.5' : 'w-8', phase === 'off' && 'hover:bg-hover has-data-popup-open:bg-hover')}>
        <IconButton
          icon={phase === 'finishing' ? <Spinner size={16} /> : <Sign isOn={isListening} />}
          label={isListening ? 'Stop dictation' : 'Dictate'}
          shortcut={isListening ? 'Esc' : undefined}
          aria-pressed={isListening}
          disabled={phase === 'finishing'}
          className={cx('size-full! rounded-full! transition-[padding] duration-200', hasArrow && 'pr-3.5', isListening ? stopSign : 'bg-transparent!')}
          // The caret stays in the field.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            const field = view()
            if (isListening) void finishDictation()
            else if (field) void startDictation(field)
          }}
        />
        {hasArrow && (
          <LanguageMenu
            side="top"
            finalFocus={messageField}
            trigger={<IconButton icon={<ChevronDown size={13} />} label={`Dictation language: ${name}`} className="absolute inset-y-0 right-0 h-8! w-5.5! rounded-l-none! rounded-r-full! bg-transparent!" />}
          />
        )}
      </div>
    </div>
  )
}

const problems: Record<Problem, { title: string; text: ReactNode }> = {
  denied: { title: 'Pak Chat can’t use the microphone', text: 'Allow it in the privacy settings of your Mac, then try again.' },
  missing: { title: 'No microphone found', text: 'Connect one and try again.' },
  silent: { title: 'The microphone is silent', text: 'It may be muted, or another one is chosen in the sound settings of your Mac.' },
  failed: { title: 'Dictation stopped', text: 'Try again. If that doesn’t help, delete the language in Settings and download it again.' },
}

export function DictationProblem() {
  const problem = useDictation((state) => state.problem)
  if (!problem) return
  const { title, text } = problems[problem]
  return (
    <div className="px-3 pt-3">
      <Notice title={title} onClose={forgetProblem} action={problem === 'denied' && <Button onClick={() => api.openMicrophoneSettings()}>Open settings</Button>}>{text}</Notice>
    </div>
  )
}
