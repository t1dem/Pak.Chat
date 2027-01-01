import type { QueuedMessage } from '@shared/types'
import { ArrowUp, Pencil, X } from 'lucide-react'
import { api } from './api'
import { Attachments } from './Attachments'
import { TextWithChats } from './ChatTile'
import { editQueued, isRunning, useStore } from './store'
import { IconButton } from './ui/kit'

/** Messages that the model has not read yet, in the order they will go. */
export function Queue() {
  const queue = useStore((state) => state.view?.queue)
  if (!queue?.items.length) return
  return (
    <div className="flex flex-col items-end gap-2 pt-2">
      {queue.items.map((item) => <Queued key={item.id} item={item} isHeld={queue.held} />)}
    </div>
  )
}

function Queued({ item, isHeld }: { item: QueuedMessage; isHeld: boolean }) {
  const chatId = useStore((state) => state.chatId)
  const isAnswering = useStore(isRunning)
  if (!chatId) return
  const isSteer = item.mode === 'steer'
  return (
    <div className="group/queued flex max-w-[82%] flex-col items-end gap-1.5">
      {item.files.length > 0 && <Attachments files={item.files} />}
      {item.text && (
        <p className="line-clamp-6 rounded-[18px] border border-dashed border-faint px-3.5 py-2 leading-normal wrap-anywhere whitespace-pre-wrap text-muted select-text">
          <TextWithChats text={item.text} />
        </p>
      )}
      <div className="flex h-7 items-center text-xs text-muted">
        {isSteer ? 'Will be read at the next step' : isHeld && !isAnswering ? 'Paused' : 'Queued'}
        {!isSteer && (
          <span className="ml-1 flex">
            <IconButton size="small" icon={ArrowUp} label="Send now" onClick={() => api.sendNow(chatId, item.id)} />
            <IconButton size="small" icon={Pencil} label="Edit" onClick={() => editQueued(item.id)} />
            <IconButton size="small" icon={X} label="Remove" onClick={() => api.unqueue(chatId, item.id)} />
          </span>
        )}
      </div>
    </div>
  )
}
