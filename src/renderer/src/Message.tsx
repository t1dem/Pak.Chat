import { Menu } from '@base-ui/react/menu'
import { type Compaction, type Message as MessageType, messageText, type Part, type Step } from '@shared/types'
import { ChevronLeft, ChevronRight, Ellipsis, GitBranch, Pencil, RotateCw } from 'lucide-react'
import { memo, useMemo } from 'react'
import { Activity, CompactionRow } from './Activity'
import { api } from './api'
import { Attachments } from './Attachments'
import { TextWithChats } from './ChatTile'
import { Markdown } from './Markdown'
import { PageTitles, readTitles } from './Sources'
import { removeIcons, splitQuotes } from './text'
import { branch, retry, startEditing, useStore } from './store'
import { Button, CopyButton, cx, IconButton, MenuItem, MenuPopup } from './ui/kit'
import { Notice } from './ui/Notice'

type Section = { type: 'text'; text: string } | Compaction | { type: 'steps'; steps: Step[] }

function group(parts: Part[]) {
  const sections: Section[] = []
  for (const part of parts) {
    // ChatGPT sometimes reports a search without saying what it was for or what it found.
    if (part.type === 'search' && part.state === 'done' && !part.query && !part.results.length) continue
    const last = sections.at(-1)
    if (part.type === 'text' || part.type === 'compaction') sections.push(part)
    else if (last?.type === 'steps') last.steps.push(part)
    else sections.push({ type: 'steps', steps: [part] })
  }
  return sections
}

function Versions({ message }: { message: MessageType }) {
  const index = message.versions.indexOf(message.id)
  const previous = message.versions[index - 1]
  const next = message.versions[index + 1]
  return (
    <div className="flex items-center">
      <IconButton icon={ChevronLeft} label="Previous version" disabled={!previous} onClick={() => previous && api.activate(previous)} />
      <span className="min-w-7 text-center text-xs text-muted tabular-nums">{index + 1}/{message.versions.length}</span>
      <IconButton icon={ChevronRight} label="Next version" disabled={!next} onClick={() => next && api.activate(next)} />
    </div>
  )
}

function Actions({ message, isBusy }: { message: MessageType; isBusy: boolean }) {
  const text = messageText(message)
  const isUser = message.role === 'user'
  return (
    <div className={cx('flex h-7 items-center text-muted', isUser ? '-mr-1.5' : '-ml-1.5')}>
      {(text || message.error) && <CopyButton copy={() => navigator.clipboard.writeText((isUser ? text : removeIcons(text)) || (message.error ?? ''))} />}
      {isUser
        ? <IconButton icon={Pencil} label="Edit" disabled={isBusy} onClick={() => startEditing(message.id)} />
        : <IconButton icon={RotateCw} label="Retry" disabled={isBusy} onClick={() => retry(message.id)} />}
      <Menu.Root>
        <Menu.Trigger render={<IconButton icon={Ellipsis} label="More" />} />
        <MenuPopup align={isUser ? 'end' : 'start'}>
          <MenuItem icon={GitBranch} onClick={() => branch(message.id)}>Branch into new chat</MenuItem>
        </MenuPopup>
      </Menu.Root>
      {message.versions.length > 1 && !isBusy && <Versions message={message} />}
    </div>
  )
}

const UserContent = ({ message }: { message: MessageType }) => {
  const pieces = splitQuotes(messageText(message))
  return (
    <div className="flex max-w-[82%] flex-col items-end gap-2">
      {message.files.length > 0 && <Attachments files={message.files} />}
      {pieces.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-[18px] bg-bubble px-3.5 py-2 leading-normal wrap-anywhere whitespace-pre-wrap select-text">
          {pieces.map((piece, index) => (
            <p key={index} className={cx(piece.isQuote && 'border-l-2 border-faint pl-2.5 text-muted', piece.isQuote && index > 0 && 'mt-2')}>
              <TextWithChats text={piece.text} />
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

/** The first line of an error says what happened, the rest what to do about it. */
function Failure({ message, isLast, isBusy }: { message: MessageType; isLast: boolean; isBusy: boolean }) {
  const provider = message.choice?.provider
  const isReady = useStore((state) => !provider || state.accounts[provider].status.state === 'signedIn')
  const [title, ...advice] = (message.error ?? '').split('\n')
  // Only the newest answer has something to fix. In the others it is history.
  const action = isLast && !isBusy && (isReady
    ? <Button onClick={() => retry(message.id)}>Retry</Button>
    : <Button onClick={() => useStore.setState({ dialog: 'settings', settingsPage: 'accounts' })}>Open Settings</Button>)
  return <Notice title={title || 'The answer failed'} action={action}>{advice.join('\n')}</Notice>
}

const AssistantContent = ({ message, isLast, isBusy }: { message: MessageType; isLast: boolean; isBusy: boolean }) => {
  const sections = useMemo(() => group(message.parts), [message.parts])
  const found = message.parts.reduce((count, part) => count + (part.type === 'search' ? part.results.length : 0), 0)
  // Every piece of new text makes new parts, but only a new result brings a title.
  const titles = useMemo(() => readTitles(message.parts), [message.id, found])
  const isLive = message.state === 'streaming'
  const last = sections.at(-1)
  return (
    <PageTitles value={titles}>
      <div className="@container flex w-full flex-col gap-2 select-text">
        {sections.map((section, index) =>
          section.type === 'text'
            ? <Markdown key={index} text={section.text} isLive={isLive && section === last} />
            : (
              <div key={index} data-skip className="select-none">
                {section.type === 'steps'
                  ? <Activity steps={section.steps} isLive={isLive && section === last} />
                  : <CompactionRow step={section} isLive={isLive} isStopped={message.state === 'stopped'} />}
              </div>
            ))}
        {/* Steps move on their own. Text needs a sign that more is coming. */}
        {isLive && last?.type !== 'steps' && !(last?.type === 'compaction' && last.state === 'running') && (
          <div data-skip role="status" aria-label="Generating response" className="flex h-7.5 items-center select-none">
            <span className="shimmer inline-block">{last?.type === 'text' ? 'Writing' : 'Thinking'}</span>
          </div>
        )}
        {message.state === 'stopped' && !message.parts.length && <p data-skip className="text-muted">Response stopped</p>}
        {message.state === 'failed' && (
          <div data-skip className="w-full"><Failure message={message} isLast={isLast} isBusy={isBusy} /></div>
        )}
      </div>
    </PageTitles>
  )
}

/** `isBusy` is true while an answer is being written somewhere in the chat. */
export const Message = memo(({ message, isBusy, isLast, isFaded }: { message: MessageType; isBusy: boolean; isLast: boolean; isFaded: boolean }) => {
  const isUser = message.role === 'user'
  return (
    <article
      data-message={message.id}
      data-role={message.role}
      // `offscreen` cuts off everything outside the message, and its buttons stick out a little.
      className={cx('group/message -mx-2 flex flex-col gap-1 px-2 transition-opacity duration-150', isFaded && 'opacity-35', isUser ? 'items-end' : 'items-start', !isLast && 'offscreen')}
    >
      {isUser ? <UserContent message={message} /> : <AssistantContent message={message} isLast={isLast} isBusy={isBusy} />}
      {message.state !== 'streaming' && (
        <div className="opacity-0 transition-opacity duration-100 group-hover/message:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100">
          <Actions message={message} isBusy={isBusy} />
        </div>
      )}
      {isUser && isLast && !isBusy && <Button onClick={() => retry(message.id)}>Get an answer</Button>}
    </article>
  )
})
