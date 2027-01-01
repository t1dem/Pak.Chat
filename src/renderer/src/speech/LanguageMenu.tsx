import { Menu } from '@base-ui/react/menu'
import { languageName } from '@shared/speech'
import { Check } from 'lucide-react'
import type { ComponentProps, ReactElement } from 'react'
import { api } from '../api'
import { useStore } from '../store'
import { menuItem, MenuLine, MenuPopup } from '../ui/kit'
import { chosenLanguage, dictationLanguages } from './session'

const automatic = 'auto'
const nameOf = (value: string) => (value === automatic ? 'Detect' : languageName(value))

/** The language to dictate in, and whether there is more than one to pick from. */
export function useDictationLanguage() {
  const chosen = useStore(chosenLanguage)
  const languages = dictationLanguages(useStore((state) => state.speech))
  return { isDetected: !chosen, name: nameOf(chosen ?? automatic), hasChoice: languages.length > 1 }
}

export function LanguageMenu({ trigger, ...position }: { trigger: ReactElement } & Omit<ComponentProps<typeof MenuPopup>, 'children'>) {
  const chosen = useStore(chosenLanguage) ?? automatic
  const languages = dictationLanguages(useStore((state) => state.speech))
  const item = (value: string) => (
    <Menu.RadioItem key={value} value={value} closeOnClick className={menuItem}>
      <span className="flex-1">{nameOf(value)}</span>
      <Menu.RadioItemIndicator><Check size={14} /></Menu.RadioItemIndicator>
    </Menu.RadioItem>
  )
  return (
    <Menu.Root>
      <Menu.Trigger render={trigger} />
      <MenuPopup align="end" {...position}>
        <Menu.RadioGroup value={chosen} onValueChange={(dictationLanguage: string) => api.updatePreferences({ dictationLanguage })}>
          {item(automatic)}
          <MenuLine />
          <div className="max-h-72 overflow-y-auto">{languages.map(item)}</div>
        </Menu.RadioGroup>
      </MenuPopup>
    </Menu.Root>
  )
}
