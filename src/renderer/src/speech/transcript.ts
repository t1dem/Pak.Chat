export type Word = { text: string; join?: boolean }
export type SpeechEvent =
  | { type: 'commit'; words: Word[] }
  | { type: 'partial'; open: Word[]; tail: Word[] }
  | { type: 'eou' | 'replace' }

/** `final` is added for good. `open` takes the place of the previous `open`. */
export type TextChange = { final: string; open: string }

/** Turns the words of one recognition into text. */
export function createTranscript() {
  let isEmpty = true
  let open = ''
  const write = (words: Word[], isFirst: boolean) => words.map((word, index) => (word.join || (isFirst && !index) ? '' : ' ') + word.text).join('')
  // The model ends words it expects to go on with dots that nobody said.
  const trim = (text: string) => text.replace(/(\.{3}|…)$/, '')

  return {
    /** Nothing if the text stays as it is. */
    add(events: SpeechEvent[], isEnd = false): TextChange | undefined {
      let final = ''
      const before = open
      for (const event of events) {
        if (event.type === 'commit' && event.words.length) {
          final += write(event.words, isEmpty)
          isEmpty = false
          open = ''
        } else if (event.type === 'partial') open = trim(write([...event.open, ...event.tail], isEmpty))
      }
      if (isEnd) {
        final = trim(final + open)
        open = ''
      }
      return final || open !== before ? { final, open } : undefined
    },
  }
}
