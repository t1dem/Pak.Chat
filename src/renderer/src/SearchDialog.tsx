import type { SearchResult } from '@shared/types'
import { MessageSquare, Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { listChats } from './chat-list'
import { openChat, useStore } from './store'
import { removeIcons } from './text'
import { cx, messageField, Modal } from './ui/kit'

export function SearchDialog() {
  const isOpen = useStore((state) => state.dialog === 'search')
  return (
    <Modal isOpen={isOpen} onClose={() => useStore.setState({ dialog: undefined })} label="Search chats" className="flex w-[560px] flex-col" top finalFocus={messageField}>
      <Results />
    </Modal>
  )
}

function Results() {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<SearchResult[]>([])
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  /** W and S pressed a moment ago. */
  const letters = useRef({ text: '', time: 0 })
  const recent = useStore((state) => state.chats)
  const isSearching = query.trim() !== ''
  const results: SearchResult[] = isSearching ? found : listChats(recent).slice(0, 8).map(({ id, title }) => ({ chatId: id, title }))

  useEffect(() => {
    if (!query.trim()) return setFound([])
    let isCurrent = true
    void api.search(query).then((next) => {
      if (!isCurrent) return
      setFound(next)
      setIndex(0)
    })
    return () => {
      isCurrent = false
    }
  }, [query])

  // The window opens with the focus in the list, where W and S choose a chat. Other letters start a search.
  useEffect(() => list.current?.focus(), [])

  useEffect(() => {
    void list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const open = async ({ chatId, messageId }: SearchResult) => {
    useStore.setState({ dialog: undefined })
    // The message may belong to a version that is not the visible one.
    if (messageId) await api.activate(messageId)
    await openChat(chatId, messageId)
  }

  const move = (step: 1 | -1) => {
    if (results.length) setIndex((index + step + results.length) % results.length)
    list.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    const isTyping = document.activeElement === field.current
    const hasModifier = event.metaKey || event.ctrlKey || event.altKey
    const isCharacter = event.key.length === 1 && !hasModifier
    // W and S by their place on the keyboard, so that they work in every layout.
    const letterStep = isTyping || !isCharacter ? undefined : event.code === 'KeyW' ? -1 : event.code === 'KeyS' ? 1 : undefined
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : letterStep
    const { text, time } = letters.current
    const recent = event.timeStamp - time < 700 ? text : ''
    letters.current = { text: letterStep && !event.repeat ? recent + event.key : '', time: event.timeStamp }

    if (step) {
      event.preventDefault()
      move(step)
    } else if (event.key === 'Tab') {
      event.preventDefault()
      const next = isTyping ? list : field
      next.current?.focus()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const result = results[index]
      if (result) void open(result)
    } else if (!isTyping && (isCharacter || event.key === 'Backspace' || (event.metaKey && event.code === 'KeyV'))) {
      // The key itself goes into the field after this. A word may begin with W or S, which have just moved the choice.
      if (isCharacter && recent) setQuery(query + recent)
      field.current?.focus()
    }
  }

  return (
    <div className="contents" onKeyDown={onKeyDown}>
      <label className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-4">
        <Search size={17} className="text-muted" />
        <input
          ref={field}
          value={query}
          placeholder="Search chats"
          className="min-w-0 flex-1 bg-transparent text-[15px] select-text"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {/* A click leaves the focus where it is, so that the keys go on working. */}
      <div ref={list} tabIndex={-1} onMouseDown={(event) => event.preventDefault()} className="fog outline-none max-h-[50vh] overflow-y-auto p-1.5">
        {results.map((result, position) => (
          <button
            key={`${result.chatId}/${result.messageId}`}
            type="button"
            tabIndex={-1}
            className={cx('flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left', position === index && 'bg-hover')}
            // Scrolling with the keys moves the rows under a pointer that stands still.
            onPointerMove={({ movementX, movementY }) => (movementX || movementY) && setIndex(position)}
            onClick={() => open(result)}
          >
            <MessageSquare size={15} strokeWidth={1.7} className="mt-0.5 text-muted" />
            <span className="min-w-0 flex-1">
              <span className="private-title block truncate">{result.title}</span>
              {result.snippet && <span className="private-title line-clamp-2 text-xs text-muted">{removeIcons(result.snippet)}</span>}
            </span>
          </button>
        ))}
        {!results.length && <p className="px-2.5 py-2 text-muted">{isSearching ? 'Nothing found' : 'No chats yet'}</p>}
      </div>
    </div>
  )
}
