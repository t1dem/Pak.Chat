import { Tabs } from '@base-ui/react/tabs'
import { Archive as ArchiveIcon, Info, Keyboard, KeyRound, type LucideIcon, MessageCircle, Mic, Palette, UsersRound, X } from 'lucide-react'
import type { ComponentType } from 'react'
import { type SettingsPage, useStore } from '../store'
import { IconButton, messageField, Modal } from '../ui/kit'
import { Accounts } from './Accounts'
import { Dictation } from './Dictation'
import { About, Appearance, Archive, Chat, Profiles, Shortcuts } from './pages'

type Page = { id: SettingsPage; name: string; icon: LucideIcon; content: ComponentType }

/** Who the user is, what happens in chats, and the app itself. */
const groups: Page[][] = [
  [{ id: 'accounts', name: 'Accounts', icon: KeyRound, content: Accounts }, { id: 'profiles', name: 'Profiles', icon: UsersRound, content: Profiles }],
  [
    { id: 'chat', name: 'Chat', icon: MessageCircle, content: Chat }, { id: 'dictation', name: 'Dictation', icon: Mic, content: Dictation },
    { id: 'archive', name: 'Archive', icon: ArchiveIcon, content: Archive },
  ],
  [
    { id: 'appearance', name: 'Appearance', icon: Palette, content: Appearance }, { id: 'shortcuts', name: 'Shortcuts', icon: Keyboard, content: Shortcuts },
    { id: 'about', name: 'About', icon: Info, content: About },
  ],
]

const close = () => useStore.setState({ dialog: undefined })

export function Settings() {
  const isOpen = useStore((state) => state.dialog === 'settings')
  const page = useStore((state) => state.settingsPage)
  return (
    <Modal isOpen={isOpen} onClose={close} label="Settings" finalFocus={messageField} className="w-[780px]">
      <Tabs.Root
        orientation="vertical"
        value={page}
        onValueChange={(settingsPage: SettingsPage) => useStore.setState({ settingsPage })}
        className="flex h-[540px] max-h-[calc(100vh-48px)]"
      >
        {/* In a small window only the icons stay. */}
        <Tabs.List activateOnFocus className="flex w-46 shrink-0 flex-col gap-4 overflow-y-auto border-r border-line p-2.5 max-sm:w-auto">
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
        {groups.flat().map(({ id, name, content: Content }) => (
          <Tabs.Panel key={id} value={id} tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
            <header className="flex h-13 shrink-0 items-center justify-between pr-3.5 pl-7.5">
              <h2 className="text-[15px] font-semibold">{name}</h2>
              <IconButton icon={X} label="Close" onClick={close} />
            </header>
            <div className="fog flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4"><Content /></div>
          </Tabs.Panel>
        ))}
      </Tabs.Root>
    </Modal>
  )
}
