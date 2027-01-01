import { PreviewCard } from '@base-ui/react/preview-card'
import type { Part } from '@shared/types'
import { Globe } from 'lucide-react'
import { createContext, useContext, useState } from 'react'
import type { ExtraProps } from 'react-markdown'
import { cx, surface } from './ui/kit'

export const domain = (url: string) => URL.parse(url)?.hostname.replace(/^www\./, '') ?? url

/** Google keeps the icons of public sites. Addresses inside a private network are never sent to it. */
function siteIcon(url: string) {
  const host = URL.parse(url)?.hostname ?? ''
  const isPublic = /\.[a-z][a-z0-9-]*$/i.test(host) && !/\.(local|localhost|internal|lan|home|corp|test|arpa)$/i.test(host)
  return isPublic
    ? `https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=32&url=${encodeURIComponent(`https://${host}`)}`
    : undefined
}

export function SiteIcon({ url, size = 16 }: { url: string; size?: number }) {
  const [isMissing, setMissing] = useState(false)
  const address = siteIcon(url)
  if (!address || isMissing) return <Globe size={size} strokeWidth={1.7} className="shrink-0 text-muted" />
  // Many icons are dark and see-through, so they get a white background in both themes.
  return <img alt="" src={address} style={{ width: size, height: size }} className="shrink-0 rounded-sm bg-white" onError={() => setMissing(true)} />
}

/** One page has several addresses: models add marks of their own to those they found. */
function pageOf(address: string) {
  const url = URL.parse(address)
  if (!url) return address
  for (const name of [...url.searchParams.keys()]) if (name.startsWith('utm_')) url.searchParams.delete(name)
  return `${domain(address)}${url.pathname.replace(/\/$/, '')}${url.search}`
}

/** The titles of the pages that the searches of an answer found. */
export const PageTitles = createContext<ReadonlyMap<string, string>>(new Map())
export const readTitles = (parts: Part[]): ReadonlyMap<string, string> =>
  new Map(parts.flatMap((part) => (part.type === 'search' ? part.results.map(({ url, title }) => [pageOf(url), title] as const) : [])))

/** A source as a small label. What page it is shows up under the pointer. */
export function Source({ url, name, hasIcon }: { url: string; name: string; hasIcon?: boolean }) {
  const title = useContext(PageTitles).get(pageOf(url)) ?? name
  return (
    <PreviewCard.Root>
      <PreviewCard.Trigger
        delay={300}
        closeDelay={100}
        render={<a href={url} target="_blank" rel="noreferrer" data-source={hasIcon ? 'icon' : ''} />}
      >
        {hasIcon && <SiteIcon url={url} size={14} />}
        <span>{name}</span>
      </PreviewCard.Trigger>
      <PreviewCard.Portal>
        <PreviewCard.Positioner side="top" sideOffset={6} collisionPadding={12} className="z-20">
          <PreviewCard.Popup
            render={<a href={url} target="_blank" rel="noreferrer" />}
            className={cx(surface, 'flex max-w-80 min-w-44 flex-col gap-1.5 px-3 py-2.5')}
          >
            <span className="flex items-center gap-2 text-xs text-muted"><SiteIcon url={url} size={14} />{domain(url)}</span>
            <span className="line-clamp-2 leading-snug font-medium">{title}</span>
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  )
}

type Element = NonNullable<ExtraProps['node']>
type Child = Element['children'][number]

const textOf = (node: Child): string =>
  node.type === 'text' ? node.value : node.type !== 'element' ? '' : node.tagName === 'br' ? '\n' : node.children.map(textOf).join('')
const isLink = (node?: Child): node is Element =>
  node?.type === 'element' && node.tagName === 'a' && /^https?:/.test(String(node.properties.href)) && textOf(node).trim() !== ''

const sourceWord = /^\s*(?:источники?|джерел[ао]|sources?)\s*(?:[:—–-]\s*|$)/i
/** What can stand between two sources of the same sentence. */
const separator = /^[\s,;·|]*(?:(?:и|й|і|та|and)\s+)?$/i

/** What a source is called. "Source", "1" or an address say less than the name of the site. */
export function sourceName(text: string, url: string) {
  const name = text.trim().replace(sourceWord, '')
  return !name || /^(\d+|https?:\S+)$/.test(name) ? domain(url) : name
}

/**
 * Finds the links that are not words of a sentence but stand after it, in parentheses or on their own, and
 * so only say where something is from. They become labels, which need no punctuation around them.
 */
export const rehypeSources = () => (root: Parent) => markSources(root)

type Parent = Pick<Element, 'children'> & { tagName?: string }

function markSources(parent: Parent, grandparent?: Parent) {
  const { children } = parent
  for (const child of children) if (child.type === 'element') markSources(child, parent)
  if (parent.tagName !== 'p' && parent.tagName !== 'li') return
  const isInList = parent.tagName === 'li' || grandparent?.tagName === 'li'
  for (let start = 0; start < children.length; start++) {
    if (!isLink(children[start])) continue
    let end = start
    for (let next = start + 1; next < children.length; next++) {
      if (isLink(children[next])) end = next
      else if (!separator.test(textOf(children[next]!))) break
    }
    const before = children.slice(0, start).map(textOf).join('').split('\n').at(-1) ?? ''
    const after = children.slice(end + 1).map(textOf).join('').split('\n')[0] ?? ''
    const isInBrackets = /\($/.test(before) && after.startsWith(')')
    const isAlone = !before.trim() || sourceWord.test(before)
    const isSource = isInBrackets
      || (isAlone ? /^\s*(?:[.;]|$)/.test(after) : /[.!?…]["»”)]*\s+$/.test(before) && /^\s*(?:[.;]|$|\p{Lu})/u.test(after))
      || (start === end && sourceWord.test(textOf(children[start]!)))
    // A list of nothing but links is there for the links.
    if (isSource && !(isInList && !before.trim() && !after.trim())) {
      for (let index = start; index <= end; index++) {
        const child = children[index]!
        if (isLink(child)) child.properties.dataSource = sourceName(textOf(child), String(child.properties.href))
        else if (child.type === 'text') child.value = ' '
      }
      const previous = children[start - 1]
      const next = children[end + 1]
      if (isInBrackets && previous?.type === 'text') previous.value = previous.value.replace(/\($/, '')
      if (next?.type === 'text') next.value = next.value.replace(isInBrackets ? /^\)/ : /^\s*[.;]/, '')
    }
    start = end
  }
}
