import catalog from './speech-packs.json'

/** The models that turn speech into text, one file for a few languages. */
export type SpeechPack = { id: string; name: string; languages: string[]; size: number; sha256: string }
export const speechPacks: SpeechPack[] = catalog.packs
export const findPack = (id: string) => speechPacks.find((pack) => pack.id === id)
export const packOf = (language: string) => speechPacks.find((pack) => pack.languages.includes(language))

/** A pack without a state is not on this computer. */
export type SpeechPackState = { state: 'ready' } | { state: 'loading'; received: number } | { state: 'failed' }
export type SpeechStates = Partial<Record<string, SpeechPackState>>

/** `vad` hears where someone speaks, `lid` in which language. Every pack needs both. */
export type SpeechData = { model: Uint8Array; vad: Uint8Array; lid: Uint8Array }

const baseOf = (language: string) => language.split('-')[0] ?? language

/** "Ukrainian" for `uk`, "Serbian (Latin)" for `sr-Latn`, "Kurdish (Sorani)" for `ku-Sorani`. */
export function languageName(language: string) {
  const name = (type: 'language' | 'script' | 'region', code: string) => {
    try {
      return new Intl.DisplayNames('en', { type, fallback: 'none' }).of(code)
    } catch {
      // Some packs name a variant in words.
    }
  }
  const variant = language.slice(baseOf(language).length + 1)
  const base = name('language', baseOf(language)) ?? language
  return variant ? `${base} (${name('script', variant) ?? name('region', variant) ?? variant.replace('-', ', ')})` : base
}

export const packName = ({ languages }: SpeechPack) => [...new Set(languages.map((language) => languageName(baseOf(language))))].join(', ')

/** Variants sound the same or are a matter of choice, so only the first of each language is listened for. */
export const spokenLanguages = (languages: string[]) => languages.filter((language, index) => languages.findIndex((other) => baseOf(other) === baseOf(language)) === index)

/** The packs for the languages of the system come first. */
export const isSuggested = (pack: SpeechPack, systemLanguages: string[]) => pack.languages.some((language) => systemLanguages.some((other) => baseOf(other) === baseOf(language)))
