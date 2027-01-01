import { chatId } from '@shared/types'
import { MessagesSquare } from 'lucide-react'
import { Fragment } from 'react'
import { isHidden, openChat, useStore } from './store'
import { cx } from './ui/kit'

/** A chat inside a text, in place of its id. With a click it opens where the text can't be edited. */
export function ChatTile({ id, canOpen }: { id: string; canOpen?: boolean }) {
  const title = useStore((state) => state.chats.find((chat) => chat.id === id.toLowerCase())?.title)
  const hasHiddenTitle = useStore(isHidden('titles'))
  if (!title) return id
  const tip = hasHiddenTitle ? undefined : title
  const look = 'inline-flex max-w-[18em] items-center gap-1.5 rounded-md bg-press px-1.5 align-bottom font-medium'
  const content = (
    <>
      <MessagesSquare size="0.95em" strokeWidth={1.9} className="text-muted" />
      <span className="private-title truncate">{title}</span>
    </>
  )
  return canOpen
    ? <button type="button" title={tip} className={cx(look, 'hover:bg-faint/40')} onClick={() => openChat(id.toLowerCase())}>{content}</button>
    : <span title={tip} className={look}>{content}</span>
}

/** A text of the user, with tiles for the chats it names. */
export const TextWithChats = ({ text }: { text: string }) =>
  text.split(chatId).map((piece, index) => (index % 2 ? <ChatTile key={index} id={piece} canOpen /> : <Fragment key={index}>{piece}</Fragment>))
