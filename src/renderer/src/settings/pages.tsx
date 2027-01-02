import { Menu } from '@base-ui/react/menu'
import { type Command, commandKeys, type PrivateThing, privateThings, type Profile, providers, toolNames } from '@shared/types'
import { ArchiveRestore, Check, ChevronDown, Minus, Pencil, Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { api } from '../api'
import { ProfileIcon } from '../ProfileIcon'
import { ProfileEditor } from '../Profiles'
import { changeZoom, loadVersions, openChat, switchProfile, useStore } from '../store'
import { Button, IconButton, menuItem, MenuPopup, SureButton } from '../ui/kit'
import { Choice, Group, Row, Toggle } from './parts'

export function Profiles() {
  const { profiles, currentProfile } = useStore((state) => state.settings)
  const [edited, setEdited] = useState<'new' | Profile['id']>()
  const editor = (profile?: Profile) => (
    <div key={profile?.id ?? 'new'} className="p-3.5">
      <ProfileEditor profile={profile} profiles={profiles} onClose={() => setEdited(undefined)} hasCancel />
    </div>
  )
  return (
    <>
      <Group>
        {profiles.map((profile) => profile.id === edited ? editor(profile) : (
          <Row key={profile.id} name={<span className="flex items-center gap-2.5"><ProfileIcon name={profile.icon} /><span className="private-profile">{profile.name}</span></span>}>
            <div className="flex items-center gap-1.5">
              {profile.id === currentProfile
                ? <span className="px-3 text-muted">Current</span>
                : <Button onClick={() => switchProfile(profile.id)}>Switch</Button>}
              <IconButton icon={Pencil} label="Edit" onClick={() => setEdited(profile.id)} />
            </div>
          </Row>
        ))}
        {edited === 'new' && editor()}
      </Group>
      {edited !== 'new' && <Button className="self-start" onClick={() => setEdited('new')}>New profile</Button>}
    </>
  )
}

const privateNames: Record<PrivateThing, string> = { titles: 'Chat titles', profiles: 'Profile names', emails: 'Emails' }

function HiddenThings() {
  const hidden = useStore((state) => state.settings.hidden)
  return (
    <Menu.Root>
      <Menu.Trigger render={<Button className="flex items-center gap-1 pr-2" />}>What to hide<ChevronDown size={14} /></Menu.Trigger>
      <MenuPopup align="end">
        {privateThings.map((thing) => (
          <Menu.CheckboxItem
            key={thing}
            className={menuItem}
            closeOnClick={false}
            checked={hidden.includes(thing)}
            onCheckedChange={(isOn) => api.updatePreferences({ hidden: privateThings.filter((other) => (other === thing ? isOn : hidden.includes(other))) })}
          >
            <span className="flex-1">{privateNames[thing]}</span>
            <Menu.CheckboxItemIndicator><Check size={14} /></Menu.CheckboxItemIndicator>
          </Menu.CheckboxItem>
        ))}
      </MenuPopup>
    </Menu.Root>
  )
}

export function Appearance() {
  const theme = useStore((state) => state.settings.theme)
  const zoom = useStore((state) => state.settings.zoom)
  const isStreaming = useStore((state) => state.settings.isStreaming)
  const hidesEmails = useStore((state) => state.settings.hidden.includes('emails'))
  return (
    <Group>
      <Row name="Theme">
        <Choice
          label="Theme" value={theme} onChange={(theme) => api.updatePreferences({ theme })}
          options={[{ value: 'system', name: 'System' }, { value: 'light', name: 'Light' }, { value: 'dark', name: 'Dark' }]}
        />
      </Row>
      <Row name="Size of text and buttons">
        <div className="flex items-center gap-1">
          {zoom !== 1 && <Button kind="quiet" onClick={() => changeZoom(1)}>Reset</Button>}
          <IconButton icon={Minus} label="Smaller" disabled={zoom <= 0.7} onClick={() => changeZoom(zoom - 0.1)} />
          <output className="w-11 text-center tabular-nums">{Math.round(zoom * 100)}%</output>
          <IconButton icon={Plus} label="Larger" disabled={zoom >= 2.5} onClick={() => changeZoom(zoom + 0.1)} />
        </div>
      </Row>
      <Row name="Streamer mode" text={`Hides what you choose.${hidesEmails ? ' Emails stay hidden when it is off too.' : ''}`}>
        <div className="flex items-center gap-3">
          <HiddenThings />
          <Toggle label="Streamer mode" isOn={isStreaming} onChange={(isStreaming) => api.updatePreferences({ isStreaming })} />
        </div>
      </Row>
    </Group>
  )
}

export function Chat() {
  const { followUp, sendWith, readsOtherChats } = useStore((state) => state.settings)
  return (
    <Group>
      <Row name="Send messages with" text={`${sendWith === 'return' ? '⇧ Return' : 'Return'} starts a new line.`}>
        <Choice
          label="Send messages with" value={sendWith} onChange={(sendWith) => api.updatePreferences({ sendWith })}
          options={[{ value: 'return', name: 'Return' }, { value: 'modReturn', name: '⌘ Return' }]}
        />
      </Row>
      <Row
        name="Messages sent during an answer"
        text={`${followUp === 'steer' ? 'Reach the model right away.' : 'Wait until the answer is finished.'} ${sendWith === 'return' ? '⌘ Return' : '⇧⌘ Return'} does the opposite.`}
      >
        <Choice
          label="Messages sent during an answer" value={followUp} onChange={(followUp) => api.updatePreferences({ followUp })}
          options={[{ value: 'steer', name: 'Steer' }, { value: 'queue', name: 'Queue' }]}
        />
      </Row>
      <Row name="Reading other chats" text="The model can look into another chat of this profile when you mention it.">
        <Toggle label="Reading other chats" isOn={readsOtherChats} onChange={(readsOtherChats) => api.updatePreferences({ readsOtherChats })} />
      </Row>
    </Group>
  )
}

const signs: Record<string, string> = { CmdOrCtrl: '⌘', Cmd: '⌘', Ctrl: '⌃', Alt: '⌥', Up: '↑', Down: '↓', '=': '+', '-': '−' }
const keysOf = (command: Command) => commandKeys[command].split('+').map((key) => signs[key] ?? key)

const Keys = ({ keys }: { keys: string[] }) => (
  <kbd className="flex gap-1 font-sans text-xs">
    {keys.map((key) => <span key={key} className="grid h-5.5 min-w-5.5 place-items-center rounded-md bg-press px-1.5">{key}</span>)}
  </kbd>
)

export function Shortcuts() {
  const { sendWith, followUp } = useStore((state) => state.settings)
  const isPlain = sendWith === 'modReturn'
  const groups: [name: string, keys: string[]][][] = [
    [
      ['New chat', keysOf('newChat')], ['Search chats', keysOf('search')], ['Previous chat', keysOf('previousChat')], ['Next chat', keysOf('nextChat')],
      ['Show or hide the sidebar', keysOf('toggleSidebar')], ['Settings', keysOf('settings')],
    ],
    [
      ['Send', isPlain ? ['⌘', 'Return'] : ['Return']], ['New line', isPlain ? ['Return'] : ['⇧', 'Return']],
      [followUp === 'steer' ? 'Send after the answer' : 'Send into the answer', isPlain ? ['⇧', '⌘', 'Return'] : ['⌘', 'Return']], ['Stop the answer', ['Esc']],
    ],
    [['Larger', keysOf('zoomIn')], ['Smaller', keysOf('zoomOut')], ['Actual size', keysOf('zoomReset')]],
  ]
  return groups.map((rows, index) => (
    <Group key={index}>
      {rows.map(([name, keys]) => (
        <div key={name} data-setting={name} className="flex min-h-9 items-center justify-between gap-6 px-3.5 py-1.5">{name}<Keys keys={keys} /></div>
      ))}
    </Group>
  ))
}

export function Archive() {
  const chats = useStore((state) => state.chats)
  const archived = chats.filter((chat) => chat.archived).sort((a, b) => b.updated - a.updated)
  if (!archived.length) return <p className="grid flex-1 place-items-center text-muted">No archived chats</p>
  return (
    <Group>
      {archived.map((chat) => (
        <div key={chat.id} className="flex h-10 items-center gap-0.5 pr-2">
          <button
            type="button"
            className="private-title h-full min-w-0 flex-1 truncate rounded-xl px-3.5 text-left focus-visible:-outline-offset-2"
            onClick={() => {
              useStore.setState({ dialog: undefined })
              void openChat(chat.id)
            }}
          >
            {chat.title}
          </button>
          <IconButton icon={ArchiveRestore} label="Unarchive" onClick={() => api.setArchived(chat.id, false)} />
          <SureButton isQuiet aria-label="Delete" title="Delete" onSure={() => api.deleteChat(chat.id)}><Trash2 size={16} strokeWidth={1.8} /></SureButton>
        </div>
      ))}
    </Group>
  )
}

export function About() {
  const versions = useStore((state) => state.versions)
  // The programs may have been updated since the last time.
  useEffect(() => void loadVersions(), [])
  const version = (text: ReactNode) => <span className="text-muted tabular-nums select-text">{text}</span>
  return (
    <Group>
      <Row name="Pak.Chat">{version(versions?.app)}</Row>
      {providers.map((provider) => (
        <Row key={provider} name={toolNames[provider]}>{version(versions && (versions.tools[provider] ?? 'Not installed'))}</Row>
      ))}
      <Row name="Log" text="Errors of the app, without your chats. Attach it when you report a problem.">
        <Button onClick={() => api.showLog()}>Show log</Button>
      </Row>
    </Group>
  )
}
