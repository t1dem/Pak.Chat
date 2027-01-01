import { Tooltip } from '@base-ui/react/tooltip'
import { privateThings, providers } from '@shared/types'
import { PanelLeft, Paperclip, SquarePen } from 'lucide-react'
import { type DragEvent, useLayoutEffect, useState } from 'react'
import { AccountRow } from './Accounts'
import { attach } from './Composer'
import { Conversation } from './Conversation'
import { SearchDialog } from './SearchDialog'
import { Settings } from './settings/Settings'
import { Sidebar } from './Sidebar'
import { isHidden, isSidebarOpen, needsSignIn, newChat, toggleSidebar, useStore } from './store'
import { cx, IconButton } from './ui/kit'
import { Toast } from './ui/Toast'

export function App() {
  const isLoaded = useStore((state) => state.isLoaded)
  const isOpen = useStore(isSidebarOpen)
  const isNarrow = useStore((state) => state.isNarrow)
  const zoom = useStore((state) => state.settings.zoom)
  const hidden = useStore((state) => privateThings.filter((thing) => isHidden(thing)(state)).join(' '))
  const title = useStore((state) => state.chats.find((chat) => chat.id === state.chatId)?.title)
  const chatId = useStore((state) => state.chatId)
  const isNew = chatId === undefined
  const isSignedOut = useStore(needsSignIn)

  // On the whole page, because menus and dialogs stand outside of the app's own element.
  useLayoutEffect(() => void (document.documentElement.dataset.hidden = hidden), [hidden])

  if (!isLoaded) return
  return (
    <Tooltip.Provider delay={500}>
      <DropArea>
        {/* Comes first: where areas overlap, the later one decides whether a click drags the window. */}
        <div className="drag fixed inset-x-0 top-0 h-13" />
        {/* The window buttons keep their size at every zoom, so the space for them changes. */}
        <div className="no-drag fixed top-0 z-10 flex h-13 items-center gap-0.5" style={{ left: 84 / zoom }}>
          <IconButton icon={PanelLeft} label={isOpen ? 'Hide sidebar' : 'Show sidebar'} shortcut="⌃⌘S" onClick={toggleSidebar} />
          <IconButton icon={SquarePen} label="New chat" shortcut="⌘N" disabled={isNew} onClick={newChat} />
        </div>
        {isOpen && isNarrow && <div className="fixed inset-0 z-5 bg-shade" onClick={toggleSidebar} />}
        {isOpen && <Sidebar />}
        <main className="relative flex min-w-0 flex-1 flex-col bg-page">
          <header className="edge absolute inset-x-0 top-0 z-2 flex h-15 items-center pb-2" style={{ paddingLeft: isOpen && !isNarrow ? 24 : 84 / zoom + 76, paddingRight: 24 }}>
            <h1 className="private-title fade-end min-w-0 flex-1 font-medium">{title}</h1>
          </header>
          {isSignedOut && isNew ? <SignIn /> : <Conversation key={chatId} />}
          <Toast />
        </main>
      </DropArea>
      <Settings />
      <SearchDialog />
    </Tooltip.Provider>
  )
}

const SignIn = () => (
  <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-6">
    <div className="w-full max-w-md">
      <h2 className="mb-3 px-2 text-[17px] font-semibold">Sign in</h2>
      <div className="flex flex-col gap-4 p-2">{providers.map((provider) => <AccountRow key={provider} provider={provider} />)}</div>
    </div>
  </div>
)

function DropArea({ children }: { children: React.ReactNode }) {
  const [isOver, setOver] = useState(false)
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')
  return (
    <div
      className={cx('flex h-full', isOver && 'bg-page')}
      onDragEnter={(event) => {
        if (hasFiles(event)) setOver(true)
      }}
      onDragOver={(event) => {
        if (hasFiles(event)) event.preventDefault()
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false)
      }}
      onDrop={(event) => {
        setOver(false)
        if (!hasFiles(event)) return
        event.preventDefault()
        void attach([...event.dataTransfer.files])
      }}
    >
      {children}
      {isOver && (
        <div
          role="status"
          className="no-drag fixed inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-page/75 text-[19px] font-semibold tracking-tight backdrop-blur-sm transition-opacity duration-150 starting:opacity-0"
        >
          <Paperclip size={40} strokeWidth={1.5} />
          Drop to attach
        </div>
      )}
    </div>
  )
}
