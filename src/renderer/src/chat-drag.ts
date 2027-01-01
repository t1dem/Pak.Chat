import type { ChatSummary } from '@shared/types'
import { type PointerEvent, type RefObject, useCallback, useState } from 'react'
import { setPinned } from './store'

type Drag = {
  chat: ChatSummary
  /** Over the other section, where letting go pins or unpins the chat. */
  isOver: boolean
  /** Where the copy under the pointer is. */
  box: { left: number; top: number; width: number }
}

/** The space above a heading belongs to the section before it. */
const headingGap = 12

/** Pins and unpins chats by dragging them from one section of the list to the other. */
export function useChatDrag(list: RefObject<HTMLElement | null>) {
  const [drag, setDrag] = useState<Drag>()

  const grab = useCallback((chat: ChatSummary, event: PointerEvent<HTMLElement>) => {
    const area = list.current
    // On a Mac, a click with Control opens the menu.
    if (!area || event.button || event.ctrlKey || chat.archived) return
    const { pointerId, clientX, clientY } = event
    const row = event.currentTarget.getBoundingClientRect()
    const listeners = new AbortController()
    const { signal } = listeners
    let isStarted = false
    let isCancelled = false
    let isOver = false

    const isOverOther = (x: number, y: number) => {
      const edges = area.getBoundingClientRect()
      const heading = (id: string) => area.querySelector(`[data-section=${id}]`)?.getBoundingClientRect()
      const pinned = heading('pinned')
      const others = heading('chats')
      if (!pinned || !others || x < edges.left || x > edges.right) return false
      // In a long list, the heading of the other section stays at the edge, over the rows.
      return y < Math.max(pinned.bottom, others.top - headingGap) !== chat.pinned
    }

    addEventListener('pointermove', (move) => {
      if (isCancelled) return
      const x = move.clientX - clientX
      const y = move.clientY - clientY
      if (!isStarted) {
        if (Math.hypot(x, y) < 5) return
        isStarted = true
        // The list gets the click that ends the drag, so no chat opens, and no row lights up on the way.
        area.setPointerCapture(pointerId)
      }
      isOver = isOverOther(move.clientX, move.clientY)
      setDrag({ chat, isOver, box: { left: row.left + x, top: row.top + y, width: row.width } })
    }, { signal })
    addEventListener('pointerup', async () => {
      listeners.abort()
      // The row stays in its new place until the list itself has it there.
      if (isOver && !isCancelled) await setPinned(chat.id, !chat.pinned)
      setDrag(undefined)
    }, { signal })
    addEventListener('pointercancel', () => {
      listeners.abort()
      setDrag(undefined)
    }, { signal })
    addEventListener('keydown', (key) => {
      if (!isStarted || key.key !== 'Escape') return
      // In the message field, the same key stops the answer.
      key.preventDefault()
      key.stopPropagation()
      isCancelled = true
      setDrag(undefined)
    }, { signal, capture: true })
  }, [list])

  return { drag, grab }
}
