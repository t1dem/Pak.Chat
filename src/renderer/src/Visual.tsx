import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useIcons } from './TextIcon'
import { changeDraft, useStore } from './store'
import { fixHeights, splitIcons } from './text'
import { messageField } from './ui/kit'
import behavior from './visual-frame.js?raw'

const shared = ['text', 'muted', 'faint', 'page', 'raised', 'line', 'hover', 'press', 'accent']

/** Looks like the app, in light and dark. The height follows the content, so nothing may ask for the height of the frame. */
const baseStyle = () => {
  const root = getComputedStyle(document.documentElement)
  return `<style>
:root { color-scheme: light dark; ${shared.map((name) => `--${name}: ${root.getPropertyValue(`--${name}`)};`).join(' ')}
  --blue: light-dark(#2f7de1, #5aa6ff); --green: light-dark(#1f9254, #4cc38a); --orange: light-dark(#d9730d, #f0a04b);
  --red: light-dark(#d1453b, #ff7b74); --purple: light-dark(#7c5cd6, #a990f5); --pink: light-dark(#c94f8c, #f08bbd); --teal: light-dark(#148a93, #4fc3cb);
  --font-sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; --font-mono: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; }
html, body { height: auto !important; min-height: 0 !important; margin: 0; padding: 0; background: transparent; }
html { overflow: auto hidden; }
body { display: flow-root; font: 14px/1.5 var(--font-sans); color: var(--text); }
*, ::before, ::after { box-sizing: border-box; }
button, input, select, textarea { font: inherit; color: inherit; accent-color: var(--accent); }
button, select, textarea, input:not([type]), input:is([type='text'], [type='number'], [type='search'], [type='date']) { padding: 5px 11px; border: 1px solid transparent; border-radius: 9px; background: var(--hover); outline: none; }
button { font-weight: 500; }
button:hover, select:hover { background: var(--press); }
button:active { opacity: 0.75; }
button:disabled { opacity: 0.4; }
button[aria-pressed='true'], button[aria-selected='true'] { background: var(--text); color: var(--page); }
:is(input, select, textarea):focus { border-color: var(--accent); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.icon { display: inline-block; vertical-align: -0.22em; }
::highlight(comments) { background: light-dark(#007aff2e, #0a84ff47); }
::highlight(comment-active) { background: light-dark(#007aff59, #0a84ff8c); }
</style>`
}

/** What a visual says goes on from its frame as this event. */
export const visualEvent = 'visual'

/** So that a chat opened again doesn't jump while its visuals load. */
const heights = new Map<string, number>()
const maxHeight = 4000

function drawIcons(html: string, find: ReturnType<typeof useIcons>) {
  if (!html.includes(':icon-')) return html
  // A parsed document is inert: nothing in it runs or loads.
  const page = new DOMParser().parseFromString(html, 'text/html')
  const draw = (tag: string, attributes: object) => {
    const element = page.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
    return element
  }
  const drawIcon = ({ name }: { name: string }) => {
    const svg = draw('svg', {
      class: 'icon', viewBox: '0 0 24 24', width: '1.2em', height: '1.2em', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    })
    svg.append(...(find(name) ?? []).map(([tag, attributes]) => draw(tag, attributes)))
    return svg
  }
  for (const element of page.querySelectorAll(':not(script, style, textarea, title)')) {
    for (const child of [...element.childNodes]) {
      if (child.nodeType !== Node.TEXT_NODE || !child.nodeValue?.includes(':icon-')) continue
      child.replaceWith(...splitIcons(child.nodeValue).map((piece) => (typeof piece === 'string' ? piece : drawIcon(piece))))
    }
  }
  return page.documentElement.innerHTML
}

/** Only the user sends messages, so a visual can do no more than write one for them. */
function offer(reply: string) {
  const { text } = useStore.getState().draft
  const added = reply.trim().slice(0, 4000)
  if (added && !text.includes(added)) changeDraft({ text: [text.trim(), added].filter(Boolean).join('\n') })
  messageField()?.focus()
}

function Frame({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const find = useIcons()
  const [height, setHeight] = useState(heights.get(html) ?? 0)
  const content = useMemo(() => baseStyle() + `<script>${behavior}</script>` + drawIcons(fixHeights(html), find), [html])

  useEffect(() => {
    const read = ({ source, data }: MessageEvent) => {
      if (!frame.current || source !== frame.current.contentWindow) return
      frame.current.dispatchEvent(new CustomEvent(visualEvent, { bubbles: true, detail: data }))
      // Clicks in the frame stay there, but menus and popovers close when they see one.
      if (data?.isPressed) for (const type of ['pointerdown', 'mousedown', 'click']) frame.current.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse' }))
      if (typeof data?.reply === 'string') offer(data.reply)
      if (typeof data?.height !== 'number') return
      const next = Math.min(Math.max(0, Math.ceil(data.height)), maxHeight)
      heights.set(html, next)
      setHeight(next)
    }
    addEventListener('message', read)
    return () => removeEventListener('message', read)
  }, [html])

  // The page in the frame writes out its own name. It belongs to no site, so it can't reach the app,
  // and the rules it is served with keep it off the network.
  return <iframe ref={frame} title="Visual" src="pakchat://visual/" name={content} sandbox="allow-scripts" className="block w-full" style={{ height }} />
}

/** HTML of a model that is drawn inside the answer, such as a chart. */
export const Visual = ({ html }: { html: string }) => (
  <div data-skip className="clear-both my-[1em]"><Suspense><Frame key={html} html={html} /></Suspense></div>
)
