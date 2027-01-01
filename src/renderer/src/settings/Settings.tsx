import { Tabs } from '@base-ui/react/tabs'
import { Archive as ArchiveIcon, ChartNoAxesColumn, Info, Keyboard, KeyRound, type LucideIcon, MessageCircle, Mic, Palette, Search, UsersRound, X } from 'lucide-react'
import { type ComponentType, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { type SettingsPage, useStore } from '../store'
import { cx, IconButton, messageField, Modal } from '../ui/kit'
import { Accounts } from './Accounts'
import { Dictation } from './Dictation'
import { About, Appearance, Archive, Chat, Profiles, Shortcuts } from './pages'
import { searchSettings } from './search'
import { Usage } from './Usage'

type Page = { id: SettingsPage; name: string; icon: LucideIcon; content: ComponentType }

/** Who the user is, what happens in chats, and the app itself. */
const groups: Page[][] = [
  [
    { id: 'accounts', name: 'Accounts', icon: KeyRound, content: Accounts }, { id: 'usage', name: 'Usage', icon: ChartNoAxesColumn, content: Usage },
    { id: 'profiles', name: 'Profiles', icon: UsersRound, content: Profiles },
  ],
  [
    { id: 'chat', name: 'Chat', icon: MessageCircle, content: Chat }, { id: 'dictation', name: 'Dictation', icon: Mic, content: Dictation },
    { id: 'archive', name: 'Archive', icon: ArchiveIcon, content: Archive },
  ],
  [
    { id: 'appearance', name: 'Appearance', icon: Palette, content: Appearance }, { id: 'shortcuts', name: 'Shortcuts', icon: Keyboard, content: Shortcuts },
    { id: 'about', name: 'About', icon: Info, content: About },
  ],
]

const pages = groups.flat()

const close = () => useStore.setState({ dialog: undefined })

/** Opens the page of a setting and points it out. */
function reveal({ page, title }: { page: SettingsPage; title: string }) {
  useStore.setState({ settingsPage: page })
  requestAnimationFrame(() => {
    const place = document.querySelector(`[role="tabpanel"] [data-setting="${CSS.escape(title)}"]`)
    place?.scrollIntoView({ block: 'center' })
    place?.animate([{ background: 'var(--press)' }, { background: 'var(--press)', offset: 0.5 }, { background: 'transparent' }], 1400)
  })
}

export function Settings() {
  const isOpen = useStore((state) => state.dialog === 'settings')
  return (
    <Modal isOpen={isOpen} onClose={close} label="Settings" finalFocus={messageField} className="w-[780px]">
      <Content />
    </Modal>
  )
}

function Content() {
  const page = useStore((state) => state.settingsPage)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const results = searchSettings(query)
  const isSearching = query.trim() !== ''

  useEffect(() => void list.current?.children[index]?.scrollIntoView({ block: 'nearest' }), [index])

  const search = (text: string) => {
    setQuery(text)
    setIndex(0)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const result = results[index]
    if (event.key === 'Escape' && query) {
      // Only the next one closes the settings.
      event.stopPropagation()
      search('')
    } else if (step && results.length) {
      event.preventDefault()
      setIndex((index + step + results.length) % results.length)
    } else if (event.key === 'Enter' && result) reveal(result)
  }

  return (
    <Tabs.Root
      orientation="vertical"
      value={page}
      onValueChange={(settingsPage: SettingsPage) => useStore.setState({ settingsPage })}
      className="flex h-[540px] max-h-[calc(100vh-48px)]"
      onKeyDown={(event) => {
        const isTyping = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
        if (!(event.metaKey && event.code === 'KeyF') && (event.key !== '/' || isTyping)) return
        event.preventDefault()
        field.current?.select()
      }}
    >
      {/* In a small window only the icons stay. */}
      <div className="flex w-46 shrink-0 flex-col border-r border-line max-sm:w-auto">
        <label className="mx-2.5 mt-2.5 flex h-8 shrink-0 items-center gap-2.5 rounded-lg bg-hover px-2.5 max-sm:hidden">
          <Search size={16} strokeWidth={1.8} className="text-muted" />
          <input
            ref={field} value={query} placeholder="Search" aria-label="Search settings" className="min-w-0 flex-1 bg-transparent select-text"
            onChange={(event) => search(event.target.value)} onKeyDown={onKeyDown}
          />
          {query && (
            <button type="button" aria-label="Clear" className="text-muted hover:text-text" onClick={() => { search(''); field.current?.focus() }}><X size={14} /></button>
          )}
        </label>
        {isSearching && (
          <div ref={list} role="listbox" aria-label="Found settings" className="flex flex-col gap-0.5 overflow-y-auto p-2.5">
            {results.map((result, position) => {
              const page = pages.find(({ id }) => id === result.page)?.name
              return (
                <button
                  key={`${result.page}/${result.title}`}
                  type="button" role="option" aria-selected={position === index} tabIndex={-1}
                  className={cx('shrink-0 rounded-lg px-2.5 py-1.5 text-left leading-snug', position === index ? 'bg-press' : 'hover:bg-hover')}
                  // The focus stays in the field, so that the keys go on working.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setIndex(position)
                    reveal(result)
                  }}
                >
                  <span className="block">{result.title}</span>
                  {page !== result.title && <span className="block text-xs text-muted">{page}</span>}
                </button>
              )
            })}
            {!results.length && <p className="px-2.5 py-1.5 text-muted">Nothing found</p>}
          </div>
        )}
        <Tabs.List activateOnFocus className={cx('flex flex-col gap-4 overflow-y-auto p-2.5', isSearching && 'hidden')}>
          {groups.map((pages, index) => (
            <div key={index} className="flex flex-col gap-0.5">
              {pages.map(({ id, name, icon: Icon }) => (
                <Tabs.Tab
                  key={id}
                  value={id}
                  className="relative flex h-8 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-muted hover:bg-hover hover:text-text focus-visible:-outline-offset-2 data-active:bg-press data-active:text-text"
                >
                  <Icon size={16} strokeWidth={1.8} />
                  <span className="max-sm:sr-only">{name}</span>
                  {/* The name shows up under the pointer only where it can't be read. */}
                  <span aria-hidden title={name} className="absolute inset-0 sm:hidden" />
                </Tabs.Tab>
              ))}
            </div>
          ))}
        </Tabs.List>
      </div>
      {pages.map(({ id, name, content: Content }) => (
        <Tabs.Panel key={id} value={id} tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
          <header className="flex h-13 shrink-0 items-center justify-between pr-3.5 pl-7.5">
            <h2 className="text-[15px] font-semibold">{name}</h2>
            <IconButton icon={X} label="Close" onClick={close} />
          </header>
          <div className="fog flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4"><Content /></div>
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  )
}
