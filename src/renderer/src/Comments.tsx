import { Popover } from '@base-ui/react/popover'
import type { Comment } from '@shared/types'
import { MessageSquareText, Trash2, X } from 'lucide-react'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { create } from 'zustand'
import { readSelection, toRange } from './ranges'
import { setComments, useStore } from './store'
import { Button, cx, IconButton, surface } from './ui/kit'
import { visualEvent } from './Visual'

type Place = Pick<Comment, 'messageId' | 'visual' | 'start' | 'end'> & { id?: string }
type Selected = Omit<Place, 'id'> & Pick<Comment, 'quote'>

/** Which comment is open. The comments themselves are part of the draft. */
const useComments = create<{ selected?: Selected; edited?: Comment; revealed?: string }>(() => ({}))

const findMessage = (id: string) => document.querySelector(`[data-message="${CSS.escape(id)}"]`)

function findRange({ messageId, start, end }: Pick<Comment, 'messageId' | 'start' | 'end'>) {
  const message = findMessage(messageId)
  return message ? toRange(message, start, end) : undefined
}

const lastRect = (range: Range) => [...range.getClientRects()].findLast((rect) => rect.width > 0) ?? range.getBoundingClientRect()

const rectSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
type Rect = z.infer<typeof rectSchema>

/** The scripts of a model run beside ours in the frame, so nothing it says is certain. */
const visualMessage = z.object({
  isReady: z.boolean().optional(),
  isPressed: z.boolean().optional(),
  selected: z.object({ quote: z.string().min(1).max(20_000), start: z.number(), end: z.number(), rect: rectSchema }).nullish(),
  places: z.record(z.string(), rectSchema).optional(),
})

/** Where the commented and the selected pieces of text are inside each visual, as its frame measured them. */
const visualRects = new WeakMap<Element, Record<string, Rect>>()
const selection = 'selection'

const deselect = (frame: HTMLIFrameElement) => tellVisual(frame, { isDeselected: true })
const framesOf = (element?: Element | null) => [...(element?.querySelectorAll('iframe') ?? [])]
const tellVisual = (frame: HTMLIFrameElement, message: object) => frame.contentWindow?.postMessage(message, '*')

function findRect({ messageId, visual, id = selection, start, end }: Place) {
  if (visual === undefined) {
    const range = findRange({ messageId, start, end })
    return range && lastRect(range)
  }
  const frame = framesOf(findMessage(messageId))[visual]
  const rect = frame && visualRects.get(frame)?.[id]
  if (!rect) return
  const origin = frame.getBoundingClientRect()
  return new DOMRect(origin.x + rect.x, origin.y + rect.y, rect.width, rect.height)
}

/** Opens the editor for the selected text. A visual measures a new comment only later, and until then the selection is its place. */
function addComment(selected: Selected) {
  const id = crypto.randomUUID()
  const frame = framesOf(findMessage(selected.messageId))[selected.visual ?? -1]
  const rects = frame && visualRects.get(frame)
  if (frame && rects?.[selection]) visualRects.set(frame, { ...rects, [id]: rects[selection] })
  useComments.setState({ selected: undefined, edited: { ...selected, id, note: '' } })
}

function save(comment: Comment) {
  const note = comment.note.trim()
  const { comments } = useStore.getState().draft
  const isKnown = comments.some((item) => item.id === comment.id)
  useComments.setState({ edited: undefined })
  if (!note) return
  const saved = { ...comment, note }
  setComments(isKnown ? comments.map((item) => (item.id === comment.id ? saved : item)) : [...comments, saved])
}

function remove(id: string) {
  useComments.setState({ edited: undefined })
  setComments(useStore.getState().draft.comments.filter((comment) => comment.id !== id))
}

const point = 'pointer-events-auto grid place-items-center rounded-full rounded-bl-none bg-pin font-semibold text-white tabular-nums'

/** Pins, the Comment button and the editor. They lie over the messages and scroll with them. */
export function CommentLayer({ content }: { content: RefObject<HTMLDivElement | null> }) {
  const view = useStore((state) => state.view)
  const comments = useStore((state) => state.draft.comments)
  const { selected, edited, revealed } = useComments()
  const shown = edited && !comments.some((comment) => comment.id === edited.id) ? [...comments, edited] : comments
  const [pins, setPins] = useState<{ comment: Comment; x: number; y: number }[]>([])

  // Not a layout effect: this layer is inside `content`, and on the first render those run before `content` is set.
  useEffect(() => {
    const element = content.current
    if (!element || (!shown.length && !CSS.highlights.size)) return setPins((old) => (old.length ? [] : old))
    const place = () => {
      const origin = element.getBoundingClientRect()
      const found = shown.flatMap((comment) => {
        const range = comment.visual === undefined && findRange(comment)
        return range ? [{ comment, range }] : []
      })
      CSS.highlights.set('comments', new Highlight(...found.map(({ range }) => range)))
      CSS.highlights.set('comment-active', new Highlight(...found.filter(({ comment }) => comment.id === edited?.id).map(({ range }) => range)))
      setPins(shown.flatMap((comment) => {
        const rect = findRect(comment)
        return rect ? [{ comment, x: rect.right - origin.left, y: rect.top - origin.top }] : []
      }))
    }
    const mark = (frame: HTMLIFrameElement) => {
      const message = frame.closest('[data-message]')
      const marks = shown.filter(({ messageId, visual }) => messageId === message?.getAttribute('data-message') && framesOf(message)[visual ?? -1] === frame)
      tellVisual(frame, { marks: marks.map(({ id, start, end }) => ({ id, start, end, isActive: id === edited?.id })) })
    }
    const hear = (event: Event) => {
      const message = event instanceof CustomEvent && visualMessage.safeParse(event.detail).data
      if (!message || !(event.target instanceof HTMLIFrameElement)) return
      if (message.isReady) mark(event.target)
      if (!message.places) return
      visualRects.set(event.target, { ...visualRects.get(event.target), ...message.places })
      place()
    }
    place()
    framesOf(element).forEach(mark)
    const observer = new ResizeObserver(place)
    observer.observe(element)
    element.addEventListener(visualEvent, hear)
    return () => {
      observer.disconnect()
      element.removeEventListener(visualEvent, hear)
    }
    // `view` changes when the messages do, and the ranges belong to their text.
  }, [content, comments, edited?.id, view])

  useEffect(() => {
    // The selection is ready only after the click has been handled.
    const read = () => setTimeout(() => useComments.setState({ selected: readSelection() }))
    const clear = () => getSelection()?.isCollapsed && useComments.getState().selected && useComments.setState({ selected: undefined })
    const element = content.current
    const hear = (event: Event) => {
      const message = event instanceof CustomEvent && visualMessage.safeParse(event.detail).data
      const frame = event.target
      if (!message || !(frame instanceof HTMLIFrameElement) || message.selected === undefined) return
      const article = frame.closest('[data-message]')
      if (!article || !message.selected) return useComments.setState({ selected: undefined })
      const { rect, ...selected } = message.selected
      visualRects.set(frame, { ...visualRects.get(frame), [selection]: rect })
      useComments.setState({ selected: { ...selected, messageId: article.getAttribute('data-message') ?? '', visual: framesOf(article).indexOf(frame) } })
    }
    // A page and a visual in it can each have a selection. Only the newest one counts.
    const press = ({ target }: PointerEvent) => {
      if (target instanceof Element && target.closest('[data-comment-button]')) return
      if (target instanceof HTMLIFrameElement) getSelection()?.removeAllRanges()
      if (useComments.getState().selected?.visual === undefined) return
      useComments.setState({ selected: undefined })
      framesOf(element).filter((frame) => frame !== target).forEach(deselect)
    }
    document.addEventListener('pointerdown', press, true)
    element?.addEventListener(visualEvent, hear)
    element?.addEventListener('pointerup', read)
    element?.addEventListener('keyup', read)
    document.addEventListener('selectionchange', clear)
    return () => {
      document.removeEventListener('pointerdown', press, true)
      element?.removeEventListener(visualEvent, hear)
      element?.removeEventListener('pointerup', read)
      element?.removeEventListener('keyup', read)
      document.removeEventListener('selectionchange', clear)
      useComments.setState({ selected: undefined, edited: undefined })
    }
  }, [content, view?.id])

  useEffect(() => {
    const comment = comments.find((item) => item.id === revealed)
    if (!comment) return
    useComments.setState({ revealed: undefined })
    const element = comment.visual === undefined
      ? findRange(comment)?.startContainer.parentElement
      : framesOf(findMessage(comment.messageId))[comment.visual]
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [revealed, comments])

  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      {pins.map(({ comment, x, y }, index) => (
        <button
          key={comment.id}
          type="button"
          aria-label={`Comment ${index + 1}: ${comment.note}`}
          title={comment.note}
          className={cx(point, 'absolute size-5 text-[11px] animate-appear')}
          style={{ left: x, top: y - 18 }}
          onClick={() => useComments.setState({ edited: comment })}
        >
          {index + 1}
        </button>
      ))}
      {selected && !edited && (
        <Popover.Root open>
          <Popover.Portal>
            <Popover.Positioner anchor={() => floating(selected)} side="top" align="center" sideOffset={6} collisionBoundary={boundary()} className="z-20">
              <Popover.Popup initialFocus={false} finalFocus={false} className={cx(surface, 'p-0.5')}>
                <button
                  type="button"
                  data-comment-button
                  className="flex h-7 items-center gap-2 rounded-[10px] px-2.5 hover:bg-hover"
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => {
                    addComment(selected)
                    getSelection()?.removeAllRanges()
                    framesOf(content.current).forEach(deselect)
                  }}
                >
                  <MessageSquareText size={15} strokeWidth={1.8} className="text-muted" />
                  Comment
                </button>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
      {edited && <Editor key={edited.id} comment={edited} isNew={!comments.some((comment) => comment.id === edited.id)} />}
    </div>
  )
}

/** Keeps popovers off the sidebar. */
const boundary = () => document.querySelector('main') ?? undefined

/** Lets a popover follow a piece of text. */
const floating = (place: Place) => ({
  getBoundingClientRect: () => findRect(place) ?? new DOMRect(),
  contextElement: findMessage(place.messageId) ?? undefined,
})

function Editor({ comment, isNew }: { comment: Comment; isNew: boolean }) {
  const [note, setNote] = useState(comment.note)
  const field = useRef<HTMLTextAreaElement>(null)
  const cancel = () => useComments.setState({ edited: undefined })
  return (
    <Popover.Root
      open
      onOpenChange={(open, { reason }) => {
        if (open) return
        // Clicking elsewhere keeps what was written.
        if (reason === 'escape-key') cancel()
        else save({ ...comment, note })
      }}
    >
      <Popover.Portal>
        <Popover.Positioner anchor={() => floating(comment)} side="bottom" align="center" sideOffset={8} collisionBoundary={boundary()} collisionPadding={12} className="z-20">
          <Popover.Popup initialFocus={field} finalFocus={false} aria-label="Comment" className={cx(surface, 'w-72 p-2')}>
            <textarea
              ref={field}
              rows={1}
              value={note}
              placeholder="Add a comment"
              className="field-sizing-content max-h-32 w-full resize-none bg-transparent px-1.5 py-1 text-sm select-text"
              onChange={(event) => setNote(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
                event.preventDefault()
                save({ ...comment, note })
              }}
            />
            <div className="mt-1.5 flex items-center justify-end gap-1.5">
              {!isNew && <IconButton icon={Trash2} label="Delete comment" className="mr-auto" onClick={() => remove(comment.id)} />}
              <Button className="bg-transparent!" onClick={cancel}>Cancel</Button>
              <Button kind="main" disabled={!note.trim()} onClick={() => save({ ...comment, note })}>Save</Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** The comments that go out with the message. A click returns to the text. */
export function CommentChips() {
  const comments = useStore((state) => state.draft.comments)
  return (
    <div className="flex gap-2 overflow-x-auto px-2.5 pt-2.5">
      {comments.map((comment, index) => (
        <div key={comment.id} className="group/chip relative shrink-0">
          <button
            type="button"
            className="flex h-11 items-center gap-2.5 rounded-xl bg-hover pr-7 pl-2.5 text-left group-hover/chip:bg-press"
            onClick={() => useComments.setState({ edited: comment, revealed: comment.id })}
          >
            <span className={cx(point, 'size-4.5 text-[10px]')}>{index + 1}</span>
            <span className="max-w-48 leading-tight">
              <span className="block truncate">{comment.note}</span>
              <span className="block truncate text-xs text-muted">{comment.quote.replace(/\s+/g, ' ')}</span>
            </span>
          </button>
          <button
            type="button"
            aria-label="Delete comment"
            className="absolute top-3 right-1.5 grid size-5 place-items-center rounded-md text-muted opacity-0 group-hover/chip:opacity-100 hover:bg-press focus-visible:opacity-100"
            onClick={() => remove(comment.id)}
          >
            <X size={12} strokeWidth={2.4} />
          </button>
        </div>
      ))}
    </div>
  )
}
