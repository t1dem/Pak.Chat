import { ContextMenu } from '@base-ui/react/context-menu'
import { Menu } from '@base-ui/react/menu'
import { type ChatFilter, type ChatSummary, everyChat } from '@shared/types'
import { Archive, ArchiveRestore, Check, ChevronRight, Copy, Ellipsis, GitBranch, ListFilter, Pencil, Pin, PinOff, Search, Settings, Trash2 } from 'lucide-react'
import { memo, type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import { useChatDrag } from './chat-drag'
import { arrangementOf, isSortedByHand, sectionsWith, sortIntoSections } from './chat-list'
import { ProfileBar, useProfileSwipe } from './Profiles'
import { DeleteChat } from './DeleteChat'
import { archive, openChat, setPinned, showToast, useStore } from './store'
import { cx, IconButton, MenuChoice, menuItem, MenuItem, MenuLine, MenuPopup, Spinner, surface } from './ui/kit'
import { Wordmark } from './Wordmark'

/** The window buttons keep their size at every zoom. */
const nameStart = (zoom: number) => 84 / zoom + 68

export function Sidebar() {
  const chats = useStore((state) => state.chats)
  const chatId = useStore((state) => state.chatId)
  const isNarrow = useStore((state) => state.isNarrow)
  const folded = useStore((state) => state.settings.foldedSections)
  const filter = useStore((state) => state.settings.chatFilter)
  const zoom = useStore((state) => state.settings.zoom)
  const savedWidth = useStore((state) => state.settings.sidebarWidth)
  const [draggedWidth, setWidth] = useState(savedWidth)
  // The narrowest list still has room for the name next to the buttons.
  const minWidth = Math.ceil(nameStart(zoom) + 88)
  const width = Math.max(minWidth, draggedWidth)
  const [renamed, setRenamed] = useState<string>()
  const [deleted, setDeleted] = useState<ChatSummary>()
  const [isAsking, setAsking] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  useProfileSwipe(sidebar)
  useEffect(() => setWidth(savedWidth), [savedWidth])

  const askToDelete = useCallback((chat: ChatSummary) => {
    setDeleted(chat)
    setAsking(true)
  }, [])

  const { drag, grab } = useChatDrag(list)
  const dragged = drag?.chat.id
  // The dragged chat already stands where it would land.
  const place = drag?.place
  const { pinned, groups, hasChats } = useMemo(
    () => (dragged && place ? sectionsWith(chats, filter, dragged, place) : sortIntoSections(chats, filter)),
    [chats, filter, dragged, place],
  )
  // The heading stays when nothing matches, as the filter in it is the way back. During a drag, it is also there to drop on.
  const sections = [
    ...(pinned.length || drag?.chat.pinnedAt !== undefined ? [{ id: 'pinned' as const, name: 'Pinned', groups: [{ name: undefined, chats: pinned }] }] : []),
    ...(hasChats || drag ? [{ id: 'chats' as const, name: 'Chats', groups }] : []),
  ]

  const resize = (event: PointerEvent<HTMLDivElement>) => {
    const start = event.clientX - width
    const move = (next: globalThis.PointerEvent) => setWidth(Math.min(360, Math.max(minWidth, next.clientX - start)))
    const handle: HTMLDivElement = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', (end) => {
      handle.removeEventListener('pointermove', move)
      void api.updatePreferences({ sidebarWidth: Math.round(Math.min(360, Math.max(minWidth, end.clientX - start))) })
    }, { once: true })
  }

  return (
    <aside ref={sidebar} className={cx('flex shrink-0 flex-col pt-13', isNarrow ? 'fixed inset-y-0 left-0 z-5 bg-page shadow-float' : 'relative')} style={{ width }}>
      <span className="pointer-events-none absolute top-0 flex h-13 items-center" style={{ left: nameStart(zoom) }}>
        <Wordmark className="h-3 w-auto overflow-visible" />
      </span>
      <button
        type="button"
        aria-keyshortcuts="Meta+K"
        className="mx-2 mb-3 flex h-8 shrink-0 items-center gap-2 rounded-lg px-2.5 text-left text-muted hover:bg-hover hover:text-text"
        onClick={() => useStore.setState({ dialog: 'search' })}
      >
        <Search size={15} strokeWidth={1.8} />
        <span className="min-w-0 flex-1 truncate">Search</span>
        <kbd className="font-sans text-xs text-faint">⌘K</kbd>
      </button>
      <div
        ref={list}
        // Without the last one, the list would scroll along with the dragged row, which has the focus.
        className={cx('fog flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-2 pb-2 [view-transition-name:chats]', drag && '[overflow-anchor:none]')}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-chat]') ?? [])]
          const index = rows.findIndex((row) => row === document.activeElement)
          if (index < 0) return
          event.preventDefault()
          const next = rows[index + (event.key === 'ArrowDown' ? 1 : -1)]
          next?.focus()
          if (next?.dataset.chat) void openChat(next.dataset.chat)
        }}
      >
        {/* One flat list, so that a row stays the same element when its chat is pinned or unpinned. */}
        {sections.flatMap(({ id, name, groups }) => {
          const isFolded = folded.includes(id)
          return [
            <div key={id} className="group/heading flex h-7 shrink-0 items-center not-first:mt-3">
              <button
                type="button"
                aria-expanded={!isFolded}
                className={cx(
                  'flex h-full min-w-0 flex-1 items-center gap-1 rounded-lg px-2.5 text-left text-xs font-medium transition-colors group-hover/heading:text-text',
                  // A folded section has no row to show that the chat goes there.
                  isFolded && id === place?.section ? 'bg-hover text-text' : 'text-muted',
                )}
                onClick={() => api.updatePreferences({ foldedSections: isFolded ? folded.filter((other) => other !== id) : [...folded, id] })}
              >
                {name}
                <ChevronRight size={13} className={cx('transition', isFolded ? undefined : 'rotate-90 opacity-0 group-hover/heading:opacity-100 group-has-focus-visible/heading:opacity-100')} />
              </button>
              {id === 'chats' && !isFolded && <FilterMenu filter={filter} />}
            </div>,
            ...(isFolded ? [] : groups).flatMap((group) => [
              group.name && <div key={group.name} className="flex h-7 shrink-0 items-end px-2.5 pb-1 text-xs text-faint">{group.name}</div>,
              ...group.chats.map((chat) => (
                <ChatRow
                  key={chat.id}
                  chat={chat}
                  isOpen={chat.id === chatId}
                  isRenaming={chat.id === renamed}
                  isDragged={chat.id === dragged}
                  onGrab={grab}
                  onRename={setRenamed}
                  onDelete={askToDelete}
                />
              )),
            ]),
            !isFolded && hasChats && !groups.length && <p key="empty" className="px-2.5 py-1 text-faint">No matching chats</p>,
          ]
        })}
      </div>
      <div className="p-2">
        <ProfileBar>
          <IconButton icon={Settings} label="Settings" shortcut="⌘," onClick={() => useStore.setState({ dialog: 'settings' })} />
        </ProfileBar>
      </div>
      <div
        className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize"
        onPointerDown={resize}
        onDoubleClick={() => api.updatePreferences({ sidebarWidth: 240 })}
      />
      {drag && (
        <div
          className={cx(surface, 'pointer-events-none fixed z-50 flex h-8 items-center gap-2 px-2.5', drag.isLanding && 'transition-[left,top,opacity] duration-160 ease-out')}
          style={drag.box}
        >
          <ChatMarks chat={drag.chat} isPinned={drag.place.section === 'pinned'} />
          <span className="private-title fade-end flex-1">{drag.chat.title}</span>
        </div>
      )}
      <DeleteChat chat={deleted} isOpen={isAsking} onClose={() => setAsking(false)} />
    </aside>
  )
}

function FilterMenu({ filter }: { filter: ChatFilter }) {
  const chats = useStore((state) => state.chats)
  const change = (next: Partial<ChatFilter>) => void api.updatePreferences({ chatFilter: { ...filter, ...next } })
  // While the list is not the usual one, the button stays in view to say why.
  const isActive = filter.status !== everyChat.status || filter.group !== everyChat.group
  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <IconButton
            size="small"
            icon={ListFilter}
            label="Filter chats"
            className={cx('mr-1', isActive ? 'text-accent!' : 'opacity-0 group-hover/heading:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100')}
          />
        }
      />
      <MenuPopup side="right" align="start" sideOffset={18}>
        <MenuChoice
          name="Status" value={filter.status} onChange={(status) => change({ status })}
          options={[{ value: 'active', name: 'Active' }, { value: 'archived', name: 'Archived' }, { value: 'all', name: 'All' }]}
        />
        <MenuChoice
          name="Group by" value={filter.group} onChange={(group) => change({ group })}
          options={[{ value: 'none', name: 'None' }, { value: 'date', name: 'Date' }, { value: 'provider', name: 'Provider' }]}
        />
        <MenuChoice
          name="Sort by" value={isSortedByHand(chats) ? 'manual' : 'activity'} onChange={(sort) => api.arrange(arrangementOf(chats, sort === 'manual'))}
          options={[{ value: 'activity', name: 'Activity' }, { value: 'manual', name: 'Manual' }]}
        />
      </MenuPopup>
    </Menu.Root>
  )
}

function ChatMarks({ chat, isPinned }: { chat: ChatSummary; isPinned: boolean }) {
  /** Archived chats stand among the others, so they need a mark. */
  const isMixed = useStore((state) => state.settings.chatFilter.status === 'all')
  return (
    <>
      {chat.archived && isMixed && <Archive size={13} className="text-muted" aria-label="Archived" />}
      {isPinned && !chat.archived && <Pin size={13} className="text-muted" aria-label="Pinned" />}
      {chat.isBranch && <GitBranch size={13} className="text-muted" aria-label="Branch" />}
    </>
  )
}

/** Remembered, because every answer changes the list, and only one row of it. */
const ChatRow = memo(function ChatRow({ chat, isOpen, isRenaming, isDragged, onGrab, onRename, onDelete }: {
  chat: ChatSummary
  isOpen: boolean
  isRenaming: boolean
  isDragged: boolean
  onGrab: (chat: ChatSummary, event: PointerEvent<HTMLElement>) => void
  onRename: (chatId: string | undefined) => void
  onDelete: (chat: ChatSummary) => void
}) {
  const isPinned = chat.pinnedAt !== undefined
  // The pointer menu and the button show the same list, in the parts of two different components.
  const actions = [
    ...(chat.archived ? [] : [{ icon: isPinned ? PinOff : Pin, name: isPinned ? 'Unpin' : 'Pin', run: () => void setPinned(chat.id, !isPinned) }]),
    { icon: Pencil, name: 'Rename', run: () => onRename(chat.id) },
    { icon: Copy, name: 'Copy ID', run: () => void navigator.clipboard.writeText(chat.id).then(() => showToast(Check, 'Chat ID copied')) },
    chat.archived
      ? { icon: ArchiveRestore, name: 'Unarchive', run: () => void api.setArchived(chat.id, false) }
      : { icon: Archive, name: 'Archive', run: () => archive(chat.id) },
  ]

  const icons = <ChatMarks chat={chat} isPinned={isPinned} />

  if (isRenaming) {
    return (
      <label className="flex h-8 shrink-0 items-center gap-2 rounded-lg bg-press px-2.5">
        {icons}
        <TitleField title={chat.title} onDone={(title) => {
          onRename(undefined)
          if (title && title !== chat.title) void api.rename(chat.id, title)
        }} />
      </label>
    )
  }

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger className={cx('group/chat relative flex h-8 shrink-0 items-center rounded-lg', isDragged ? 'bg-hover *:opacity-0' : isOpen ? 'bg-press' : 'hover:bg-hover has-data-popup-open:bg-hover data-popup-open:bg-hover')}>
        <button
          type="button"
          data-chat={chat.id}
          aria-current={isOpen ? 'page' : undefined}
          className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 text-left"
          onPointerDown={(event) => onGrab(chat, event)}
          onClick={() => openChat(chat.id)}
          onDoubleClick={() => onRename(chat.id)}
        >
          {icons}
          <span className={cx('private-title fade-end min-w-0 flex-1', chat.unread && 'font-semibold')}>{chat.title}</span>
        </button>
        <span className="mr-2.5 grid shrink-0 place-items-center group-hover/chat:hidden group-has-data-popup-open/chat:hidden">
          {chat.running
            ? <Spinner size={13} label="Generating response" />
            : chat.unread && <span className="size-2 rounded-full bg-accent" role="img" aria-label="New reply" />}
        </span>
        <span className="mr-1 hidden group-hover/chat:block group-has-data-popup-open/chat:block">
          <Menu.Root>
            <Menu.Trigger render={<IconButton size="small" icon={Ellipsis} label="More" />} />
            <MenuPopup align="start">
              {actions.map(({ icon, name, run }) => <MenuItem key={name} icon={icon} onClick={run}>{name}</MenuItem>)}
              <MenuLine />
              <MenuItem icon={Trash2} isDanger onClick={() => onDelete(chat)}>Delete…</MenuItem>
            </MenuPopup>
          </Menu.Root>
        </span>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="z-40">
          <ContextMenu.Popup className={cx(surface, 'min-w-44 p-1')}>
            {actions.map(({ icon: Icon, name, run }) => (
              <ContextMenu.Item key={name} className={menuItem} onClick={run}>
                <Icon size={15} strokeWidth={1.8} className="text-muted" />
                {name}
              </ContextMenu.Item>
            ))}
            <ContextMenu.Separator className="mx-2.5 my-1 h-px bg-line" />
            <ContextMenu.Item className={cx(menuItem, 'text-danger')} onClick={() => onDelete(chat)}>
              <Trash2 size={15} strokeWidth={1.8} />
              Delete…
            </ContextMenu.Item>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
})

function TitleField({ title, onDone }: { title: string; onDone: (title?: string) => void }) {
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // The menu that opened this field gives the focus back to its button first.
    const timer = setTimeout(() => field.current?.select(), 50)
    return () => clearTimeout(timer)
  }, [])
  return (
    <input
      ref={field}
      defaultValue={title}
      maxLength={120}
      aria-label="Chat title"
      className="min-w-0 flex-1 bg-transparent select-text"
      onBlur={(event) => document.hasFocus() && onDone(event.target.value.trim())}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) onDone(event.currentTarget.value.trim())
        else if (event.key === 'Escape') onDone()
      }}
    />
  )
}
