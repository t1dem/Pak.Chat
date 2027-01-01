import { handoffSources } from '@shared/types'
import { ArrowDown } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CommentLayer } from './Comments'
import { Composer } from './Composer'
import { Handoff } from './Handoff'
import { Message } from './Message'
import { Queue } from './Queue'
import { isRunning, useStore } from './store'
import { cx } from './ui/kit'

/** A long chat opens with its latest messages. Earlier ones are added while scrolling up. */
const pageSize = 24
const column = 'mx-auto w-full max-w-[728px] px-6'

export function Conversation() {
  const view = useStore((state) => state.view)
  const target = useStore((state) => state.target)
  const editing = useStore((state) => state.editing)
  const isBusy = useStore(isRunning)
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  /** New text keeps the end in view until the reader scrolls up. */
  const followsEnd = useRef(true)
  const lastTop = useRef(0)
  const [isNearEnd, setNearEnd] = useState(true)
  const [count, setCount] = useState(pageSize)
  const [footerHeight, setFooterHeight] = useState(0)

  const messages = view?.messages ?? []
  // Sending an edited message starts the chat again from it, so what came after it turns grey.
  const edited = editing ? messages.findIndex((message) => message.id === editing.messageId) : -1
  const first = Math.max(0, messages.length - count)
  const lastUser = messages.findLast((message) => message.role === 'user')?.id

  const scrollToEnd = (behavior?: ScrollBehavior) => {
    followsEnd.current = true
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior })
  }

  // The reader's own message always comes into view.
  useLayoutEffect(() => scrollToEnd(), [lastUser])

  // A taller field makes the page longer, after the observer below has already scrolled.
  useLayoutEffect(() => {
    if (followsEnd.current) scrollToEnd()
  }, [footerHeight])

  useEffect(() => {
    const elements = [scroller.current, content.current, footer.current].filter((element) => element !== null)
    const observer = new ResizeObserver(() => {
      setFooterHeight(footer.current?.offsetHeight ?? 0)
      if (followsEnd.current) scrollToEnd()
    })
    for (const element of elements) observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // A search result can be far above the messages that are shown.
  useEffect(() => {
    const index = target ? messages.findIndex((message) => message.id === target) : -1
    if (index < 0) return
    if (index < first) return setCount(messages.length - index + 4)
    followsEnd.current = false
    useStore.setState({ target: undefined })
    const element = content.current?.querySelector(`[data-message="${target}"]`)
    element?.scrollIntoView({ block: 'center' })
    element?.animate(
      [{ backgroundColor: 'var(--hover)', boxShadow: '0 0 0 8px var(--hover)', borderRadius: '12px' }, { borderRadius: '12px' }],
      { duration: 1600 },
    )
  })

  const onScroll = () => {
    const element = scroller.current
    if (!element) return
    const isNear = element.scrollHeight - element.scrollTop - element.clientHeight < 40
    // Text that is still being laid out also moves the end away. Only scrolling up means the reader left it.
    if (isNear) followsEnd.current = true
    else if (element.scrollTop < lastTop.current) followsEnd.current = false
    lastTop.current = element.scrollTop
    setNearEnd(isNear)
    if (element.scrollTop < 600 && first > 0) setCount(count + pageSize)
  }

  return (
    <div className="relative isolate min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="h-full scroll-pt-15 overflow-y-auto">
        <div className={column} style={{ paddingBottom: footerHeight + 12 }}>
          <div ref={content} className="relative flex flex-col gap-1 pt-16 text-sm">
            {messages.slice(first).map((message, index) => {
              const from = handoffSources(messages, first + index)
              const isFaded = edited >= 0 && first + index > edited
              return (
                <Fragment key={message.id}>
                  {from.length > 0 && message.choice && <Handoff from={from} to={message.choice} isFaded={isFaded} />}
                  <Message message={message} isBusy={isBusy} isLast={first + index === messages.length - 1} isFaded={isFaded} />
                </Fragment>
              )
            })}
            <Queue />
            <CommentLayer content={content} />
          </div>
        </div>
      </div>
      <div ref={footer} className={cx(column, 'pointer-events-none absolute inset-x-0 bottom-0 pb-4')}>
        {!isNearEnd && (
          <button
            type="button"
            aria-label="Scroll to end"
            className="pointer-events-auto absolute -top-9 left-1/2 grid size-7 -translate-x-1/2 place-items-center rounded-full bg-raised text-muted shadow-float animate-appear hover:text-text"
            onClick={() => scrollToEnd('smooth')}
          >
            <ArrowDown size={15} />
          </button>
        )}
        {/* Messages fade out behind the field instead of showing up again below it. */}
        <div className="absolute inset-x-0 bottom-0 h-12 bg-linear-to-t from-page from-35% to-transparent" />
        <div className="pointer-events-auto relative"><Composer /></div>
      </div>
    </div>
  )
}
