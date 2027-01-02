import type { Compaction, Step } from '@shared/types'
import { Brain, ChevronRight, CircleAlert, FileText, Globe, History, Images, type LucideIcon, MessagesSquare, Minimize2, SquareTerminal } from 'lucide-react'
import { type MouseEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { domain, SiteIcon } from './Sources'
import { openChat, useStore } from './store'
import { cx } from './ui/kit'

const plain = (text: string) => text.replace(/[*_`#]+/g, '').replace(/\s+/g, ' ').trim()

function Row({ icon: Icon, isLive, isWarning, isOpen, onToggle, children }: {
  icon: LucideIcon
  isLive?: boolean
  isWarning?: boolean
  isOpen?: boolean
  onToggle?: () => void
  children: ReactNode
}) {
  const content = (
    <>
      <Icon size={15} strokeWidth={1.7} className={isWarning ? 'text-warning' : undefined} />
      <span className={cx('min-w-0 truncate', isLive && 'shimmer')}>{children}</span>
      {onToggle && <ChevronRight size={14} className={cx('transition-transform', isOpen && 'rotate-90')} />}
    </>
  )
  const layout = 'flex h-7.5 w-full items-center gap-2 rounded-lg text-left text-muted'
  if (!onToggle) return <div className={layout}>{content}</div>
  return (
    <button type="button" aria-expanded={isOpen} onClick={onToggle} className={cx(layout, 'transition-colors hover:text-text')}>
      {content}
    </button>
  )
}

const Name = ({ children }: { children: ReactNode }) => <span className="text-text">{children}</span>

function Thought({ text, isLive }: { text: string; isLive: boolean }) {
  const [isOpen, setOpen] = useState(false)
  // While the model thinks, the row shows the thought it is at.
  const lines = text.split('\n').filter((line) => line.trim())
  const preview = plain((isLive ? lines.at(-1) : lines[0]) ?? '')
  return (
    <>
      <Row icon={Brain} isLive={isLive} isOpen={isOpen} onToggle={() => setOpen(!isOpen)}>{isOpen || !preview ? 'Thought' : preview}</Row>
      {isOpen && (
        <div className="mt-0.5 mb-2 ml-[7px] border-l border-line pl-4 leading-relaxed whitespace-pre-wrap text-muted select-text">
          {text.replace(/\*\*/g, '').trim()}
        </div>
      )}
    </>
  )
}

function Search({ step, isLive }: { step: Step & { type: 'search' }; isLive: boolean }) {
  const [isOpen, setOpen] = useState(false)
  if (isLive && step.state === 'running') {
    return <Row icon={Globe} isLive>{step.query ? `Searching the web for ${step.query}` : 'Searching the web'}</Row>
  }
  if (step.state === 'failed') return <Row icon={CircleAlert} isWarning>Couldn’t search {step.query && <>for <Name>{step.query}</Name></>}</Row>
  const title = step.query ? <>Searched for <Name>{step.query}</Name></> : 'Searched the web'
  if (!step.results.length) return <Row icon={Globe}>{title}</Row>
  return (
    <>
      <Row icon={Globe} isOpen={isOpen} onToggle={() => setOpen(!isOpen)}>{title}</Row>
      {isOpen && (
        <ul className="mb-2 flex flex-col gap-1 py-0.5 pl-6">
          {step.results.map((result, index) => (
            <li key={index} className="flex items-center gap-2">
              <SiteIcon url={result.url} />
              <a href={result.url} target="_blank" rel="noreferrer" title={result.url} className="min-w-0 truncate hover:underline">{result.title}</a>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** A command without the long way to the folder of the chat, which says nothing to the user. */
const shorten = (command: string) => command
  .replace(/^\s*cd ("[^"]*"|'[^']*'|\S+)\s*(&&|;|\n)\s*/, '')
  .replace(/(["'])\/(?:(?!\1).)*\/((?:(?!\1)[^/])+)\1/g, '$2')
  .replace(/(^|[\s=])\/(?:[^\s/]+\/)+([^\s/]+)/g, '$1$2')
  .replace(/\s+/g, ' ').trim()

function Command({ step, isLive }: { step: Step & { type: 'command' }; isLive: boolean }) {
  const [isOpen, setOpen] = useState(false)
  const isRunning = isLive && step.state === 'running'
  const title = step.title || shorten(step.command)
  return (
    <>
      <Row icon={SquareTerminal} isLive={isRunning} isOpen={isOpen} onToggle={() => setOpen(!isOpen)}>{isRunning ? title : <>Ran <Name>{title}</Name></>}</Row>
      {isOpen && <pre className="mt-0.5 mb-2 ml-[7px] border-l border-line pl-4 font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap text-muted select-text">{step.command}</pre>}
    </>
  )
}

function StepRow({ step, isLive }: { step: Step; isLive: boolean }) {
  switch (step.type) {
    case 'thought': return <Thought text={step.text} isLive={isLive} />
    case 'search': return <Search step={step} isLive={isLive} />
    case 'page': {
      const name = domain(step.url)
      if (isLive && step.state === 'running') return <Row icon={Globe} isLive>{`Reading ${name}`}</Row>
      if (step.state === 'failed') return <Row icon={CircleAlert} isWarning>Couldn’t open <Name>{name}</Name></Row>
      return <Row icon={Globe}>Read <a href={step.url} target="_blank" rel="noreferrer" title={step.url} className="text-text hover:underline">{name}</a></Row>
    }
    case 'file':
      if (isLive && step.state === 'running') return <Row icon={FileText} isLive>{`Reading ${step.name}`}</Row>
      if (step.state === 'failed') return <Row icon={CircleAlert} isWarning>Couldn’t open <Name>{step.name || 'a file'}</Name></Row>
      return <Row icon={FileText}>Read <Name>{step.name}</Name></Row>
    case 'command': return <Command step={step} isLive={isLive} />
    case 'photos': {
      const subject = step.page ? `on ${domain(step.page)}` : step.query && `of ${step.query}`
      if (isLive && step.state === 'running') return <Row icon={Images} isLive>{`Looking for photos ${subject}`}</Row>
      if (step.state === 'failed') return <Row icon={CircleAlert} isWarning>Couldn’t find photos <Name>{subject}</Name></Row>
      return <Row icon={Images}>Looked for photos <Name>{subject}</Name></Row>
    }
    case 'chats': {
      const subject = step.query && <> for <Name>{step.query}</Name></>
      if (isLive && step.state === 'running') return <Row icon={MessagesSquare} isLive>{step.query ? `Searching your chats for ${step.query}` : 'Looking through your chats'}</Row>
      if (step.state === 'failed') return <Row icon={CircleAlert} isWarning>Couldn’t search your chats{subject}</Row>
      return <Row icon={MessagesSquare}>{subject ? <>Searched your chats{subject}</> : 'Looked through your chats'}</Row>
    }
    case 'history':
      if (step.chat) return <OtherChat id={step.chat} state={isLive || step.state !== 'running' ? step.state : 'done'} />
      if (isLive && step.state === 'running') return <Row icon={History} isLive>Reading earlier messages</Row>
      if (step.state === 'failed') return <Row icon={CircleAlert} isWarning>Couldn’t read earlier messages</Row>
      return <Row icon={History}>Read earlier messages</Row>
  }
}

const tokens = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 })

/** Tells why the model may have forgotten details from here on. It stays in view, unlike the steps. */
export function CompactionRow({ step, isLive, isStopped }: { step: Compaction; isLive: boolean; isStopped: boolean }) {
  if (isLive && step.state === 'running') return <Row icon={Minimize2} isLive>Compacting context</Row>
  if (step.state !== 'done') return isStopped
    ? <Row icon={Minimize2}>Context compaction stopped</Row>
    : <Row icon={CircleAlert} isWarning>Context compaction failed</Row>
  const { before, after } = step
  return (
    <Row icon={Minimize2}>
      Context compacted
      {/* A short conversation can come out longer, and then the sizes would only confuse. */}
      {before !== undefined && after !== undefined && after < before && <span className="ml-1.5 text-xs tabular-nums">({tokens.format(before)} → {tokens.format(after)} tokens)</span>}
    </Row>
  )
}

/** A chat the model read. Its name leads to it. */
function OtherChat({ id, state }: { id: string; state: 'running' | 'done' | 'failed' }) {
  const title = useStore((store) => store.chats.find((chat) => chat.id === id)?.title)
  if (state === 'running') return <Row icon={MessagesSquare} isLive>Reading {title ? <span className="private-title">{title}</span> : 'another chat'}</Row>
  if (state === 'failed') return <Row icon={CircleAlert} isWarning>Couldn’t read <Name>{title ? <span className="private-title">{title}</span> : 'another chat'}</Name></Row>
  if (!title) return <Row icon={MessagesSquare}>Read a deleted chat</Row>
  return <Row icon={MessagesSquare}>Read <button type="button" className="private-title text-text hover:underline" onClick={() => openChat(id)}>{title}</button></Row>
}

/** Describes all steps in one line, such as "Searched the web, read 2 pages". */
function summarize(steps: Step[]) {
  const count = (type: Step['type']) => steps.filter((step) => step.type === type && !('state' in step && step.state === 'failed')).length
  const many = (number: number, name: string) => `read ${number} ${name}${number === 1 ? '' : 's'}`
  const pages = count('page')
  const files = count('file')
  const commands = steps.filter((step) => step.type === 'command').length
  // One long chat takes several calls.
  const chats = new Set(steps.flatMap((step) => (step.type === 'history' && step.state !== 'failed' ? step.chat ?? [] : []))).size
  const parts = [
    count('search') && 'searched the web', pages && many(pages, 'page'), files && many(files, 'file'), commands && `ran ${commands} command${commands === 1 ? '' : 's'}`, count('photos') && 'looked for photos',
    count('chats') && 'searched your chats',
    steps.some((step) => step.type === 'history' && !step.chat && step.state !== 'failed') && 'read earlier messages',
    chats && many(chats, 'chat'),
  ].filter((part) => typeof part === 'string')
  const text = parts.join(', ')
  return text ? text[0]?.toUpperCase() + text.slice(1) : 'Tried to look things up'
}

/** Shows ten rows at a time. Half a row more, in the fog, tells that there is something to scroll to. */
function StepList({ isLive, children }: { isLive: boolean; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null)
  /** New steps keep the end in view until the reader scrolls up or opens a step. */
  const followsEnd = useRef(true)

  useLayoutEffect(() => {
    if (isLive && followsEnd.current) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [isLive, children])

  const onScroll = () => {
    const element = list.current
    if (element) followsEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < 8
  }

  // What opens under one of the last rows would stay out of view.
  const onClick = (event: MouseEvent) => {
    const row = event.target instanceof Element && event.target.closest('button[aria-expanded]')
    if (!row) return
    followsEnd.current = false
    requestAnimationFrame(() => {
      const details = row.getAttribute('aria-expanded') === 'true' && row.nextElementSibling
      if (!list.current || !details) return
      const box = list.current.getBoundingClientRect()
      const below = details.getBoundingClientRect().bottom - box.bottom
      const above = row.getBoundingClientRect().top - box.top
      if (below > 0) list.current.scrollBy({ top: Math.min(below, above) + 15 })
    })
  }

  return (
    <div className="mb-1 ml-[7px] border-l border-line pl-4">
      {/* The scroll bar stays beside the rows, not on top of them. */}
      <div ref={list} onScroll={onScroll} onClick={onClick} className="fog -mr-4 max-h-78.75 overflow-y-auto pr-4 [--fog-size:15px]">{children}</div>
    </div>
  )
}

/**
 * What the model did before a piece of its answer. Two steps or more go under one line. They are in
 * view while the model works, and fold away once its text begins.
 */
export function Activity({ steps, isLive }: { steps: Step[]; isLive: boolean }) {
  /** What the reader chose. It holds until the work ends. */
  const [choice, setChoice] = useState<{ isOpen: boolean; isLive: boolean }>()
  const isOpen = choice?.isLive === isLive ? choice.isOpen : isLive
  const isActive = (step: Step, index: number) =>
    isLive && ('state' in step ? step.state === 'running' : index === steps.length - 1)
  const rows = steps.map((step, index) => <StepRow key={index} step={step} isLive={isActive(step, index)} />)
  if (steps.length < 2) return <div>{rows}</div>
  if (steps.every((step) => step.type === 'thought')) return <Thought text={steps.map((step) => step.text).join('\n\n')} isLive={isLive} />

  const icon = steps.some((step) => step.type === 'search' || step.type === 'page') ? Globe : steps.some((step) => step.type === 'photos') ? Images
    : steps.some((step) => step.type === 'chats' || (step.type === 'history' && step.chat)) ? MessagesSquare
      : steps.some((step) => step.type === 'command') ? SquareTerminal : FileText
  return (
    <div>
      {/* Between two steps nothing below moves, so this line shows that the work goes on. */}
      <Row icon={icon} isLive={isLive && !(isOpen && steps.some(isActive))} isOpen={isOpen} onToggle={() => setChoice({ isOpen: !isOpen, isLive })}>
        {summarize(steps)}
      </Row>
      {isOpen && <StepList isLive={isLive}>{rows}</StepList>}
    </div>
  )
}
