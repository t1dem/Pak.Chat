import type { ChatSummary } from '@shared/types'
import { type PointerEvent, type RefObject, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { arrangeWith, type Place, placeOf, sectionsWith, usualPlaceOf } from './chat-list'
import { arrange, useStore } from './store'

type Drag = {
  chat: ChatSummary
  place: Place
  /** Where the copy under the pointer is. */
  box: { left: number; top: number; width: number; opacity?: number }
  /** Let go: the copy moves into its place in the list. */
  isLanding?: boolean
}

// All headings have one height, and all rows have another, both with the gap after them. Counting is steadier than
// measuring, because the rows are still on the move while the pointer already goes on.
const headingHeight = 29
const rowHeight = 33
const sectionGap = 12
const landingTime = 160
/** So close to an end of the list, the list scrolls by itself. */
const edge = 36

const isSame = (a: Place, b: Place) => a.section === b.section && a.index === b.index

/** The place for a chat at a height in the list, which shows it at `current`. */
function findPlace(y: number, chat: ChatSummary, current: Place): Place {
  const { chats, settings: { chatFilter, foldedSections } } = useStore.getState()
  const usual = usualPlaceOf(chats, chatFilter, chat.id) ?? { section: 'chats', index: 0 }
  const { pinned, groups } = sectionsWith(chats, chatFilter, chat.id, usual)
  // Without pinned chats, the section appears once the chat is over the top of the list.
  const isPinnedShown = pinned.length > 0 || chat.pinnedAt !== undefined || current.section === 'pinned'
  const pinnedRows = foldedSections.includes('pinned') ? 0 : pinned.length
  const index = (start: number, count: number) => Math.max(0, Math.min(count, Math.floor((y - start) / rowHeight)))

  let top = headingHeight + (isPinnedShown ? headingHeight + pinnedRows * rowHeight + sectionGap : 0)
  if (y < top) return { section: 'pinned', index: index(headingHeight, pinnedRows) }
  if (foldedSections.includes('chats')) return usual
  for (const group of groups) {
    if (group.name) top += headingHeight
    // A chat can't leave its group: its date and its provider stay the same.
    if (group.chats.some(({ id }) => id === chat.id)) return { section: 'chats', index: index(top, group.chats.length - 1) }
    top += group.chats.length * rowHeight
  }
  return usual
}

/** Pins, unpins and sorts chats by dragging them. */
export function useChatDrag(list: RefObject<HTMLElement | null>) {
  const [drag, setDrag] = useState<Drag>()
  /** The latest drag. An earlier one may still be landing. */
  const latest = useRef<AbortSignal>(undefined)
  const tops = useRef<Map<Element, number>>(undefined)

  // The rows make room: each one that got another place slides there from the old one.
  useLayoutEffect(() => {
    if (!tops.current || !list.current) return
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches
    const next = measure(list.current)
    for (const [row, top] of next) {
      const step = (tops.current.get(row) ?? top) - top
      // They add up, so that a row can turn around halfway without a jump.
      if (step && !isStill) row.animate({ transform: [`translateY(${step}px)`, 'translateY(0)'] }, { duration: landingTime, easing: 'ease-out', composite: 'add' })
    }
    tops.current = drag && next
  }, [list, drag?.chat.id, drag?.place.section, drag?.place.index])

  const grab = useCallback((chat: ChatSummary, event: PointerEvent<HTMLElement>) => {
    const area = list.current
    const row = event.currentTarget.parentElement?.getBoundingClientRect()
    // On a Mac, a click with Control opens the menu.
    if (!area || !row || event.button || event.ctrlKey || chat.archived) return
    const { pointerId, clientX, clientY } = event
    const listeners = new AbortController()
    const { signal } = listeners
    let home: Place = { section: 'chats', index: 0 }
    let place = home
    let pointer = { x: clientX, y: clientY }
    let frame = 0
    let lastTime = 0

    const show = (more?: Partial<Drag>) =>
      setDrag({ chat, place, box: { left: row.left + pointer.x - clientX, top: row.top + pointer.y - clientY, width: row.width }, ...more })

    const isOutside = ({ left, right }: DOMRect) => pointer.x < left || pointer.x > right

    /** Faster the further the pointer goes past the end, and only the way it went, as a row can be grabbed at the end. */
    const scroll = (seconds: number) => {
      const edges = area.getBoundingClientRect()
      if (isOutside(edges)) return
      const up = pointer.y < clientY ? edges.top + edge - pointer.y : 0
      const down = pointer.y > clientY ? pointer.y - edges.bottom + edge : 0
      const speed = (past: number) => (past > 0 ? Math.min(2600, 100 + past * 25) : 0)
      area.scrollTop += (speed(down) - speed(up)) * seconds
    }

    const step = (time: number) => {
      scroll(Math.min(0.05, (time - (lastTime || time)) / 1000))
      lastTime = time
      const edges = area.getBoundingClientRect()
      const next = isOutside(edges) ? home : findPlace(pointer.y - edges.top + area.scrollTop, chat, place)
      if (!isSame(next, place)) place = next
      show()
      frame = requestAnimationFrame(step)
    }

    const land = async () => {
      listeners.abort()
      if (!frame) return
      cancelAnimationFrame(frame)
      // Another profile may have come into the sidebar in the meantime.
      const { chats, settings } = useStore.getState()
      const isChanged = !isSame(place, home) && chats.some(({ id }) => id === chat.id)
      flushSync(() => show())
      const slot = area.querySelector(`[data-chat="${chat.id}"]`)?.parentElement
      const edges = area.getBoundingClientRect()
      const top = slot?.offsetParent ? slot.offsetParent.getBoundingClientRect().top + slot.offsetTop - area.scrollTop : edges.top
      const isInView = slot && top > edges.top - rowHeight && top < edges.bottom
      show({ isLanding: true, box: { left: row.left, top: Math.max(edges.top, Math.min(edges.bottom - rowHeight, top)), width: row.width, opacity: isInView ? 1 : 0 } })
      const saving = isChanged && arrange(arrangeWith(chats, settings.chatFilter, chat.id, place))
      // The list shows the new place by itself until it is saved.
      await Promise.allSettled([saving, new Promise((done) => setTimeout(done, landingTime))])
      if (latest.current === signal) setDrag(undefined)
    }
    const cancel = () => {
      place = home
      void land()
    }

    addEventListener('pointermove', (move) => {
      pointer = { x: move.clientX, y: move.clientY }
      if (frame || Math.hypot(pointer.x - clientX, pointer.y - clientY) < 5) return
      const { chats, settings } = useStore.getState()
      const start = placeOf(chats, settings.chatFilter, chat.id)
      if (!start) return
      home = start
      place = start
      latest.current = signal
      tops.current = measure(area)
      // The list gets the click that ends the drag, so no chat opens, and no row lights up on the way.
      area.setPointerCapture(pointerId)
      frame = requestAnimationFrame(step)
    }, { signal })
    addEventListener('pointerup', () => void land(), { signal })
    addEventListener('pointercancel', cancel, { signal })
    addEventListener('keydown', (key) => {
      if (!frame || key.key !== 'Escape') return
      // In the message field, the same key stops the answer.
      key.preventDefault()
      key.stopPropagation()
      cancel()
    }, { signal, capture: true })
  }, [list])

  return { drag, grab }
}

/** Where the rows and headings stand, apart from any movement and scrolling. */
const measure = (list: HTMLElement) =>
  new Map<Element, number>([...list.children].flatMap((row) => (row instanceof HTMLElement ? [[row, row.offsetTop]] : [])))
