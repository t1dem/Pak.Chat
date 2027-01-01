import { Icon, type IconNode } from 'lucide-react'
import { Suspense, use } from 'react'
import type { ExtraProps } from 'react-markdown'
import { splitIcons } from './text'

type Icons = { icons: Record<string, IconNode | undefined>; formerNames: Record<string, string | undefined> }

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements { 'text-icon': { name: string } }
  }
}

let loading: Promise<Icons> | undefined
// Written by scripts/text-icons.mjs. Half a megabyte, so it waits for the first icon.
const load = () => (loading ??= import('./text-icons.json').then((file) => file.default as unknown as Icons))

/** Finds an icon by its name. While the icons load, the component that asks is not shown. */
export function useIcons() {
  const { icons, formerNames } = use(load())
  return (name: string) => icons[name] ?? icons[formerNames[name] ?? '']
}

function Drawing({ name }: { name: string }) {
  const node = useIcons()(name)
  return node && <Icon iconNode={node} size="1.2em" strokeWidth={1.8} aria-hidden data-icon={name} className="text-icon" />
}

export const TextIcon = ({ name }: { name: string }) => (
  <Suspense fallback={<span className="text-icon inline-block size-[1.2em]" />}><Drawing name={name} /></Suspense>
)

type Element = NonNullable<ExtraProps['node']>

/** Turns `:icon-rocket:` into an icon everywhere but in code. */
export const rehypeIcons = () => function visit(parent: Pick<Element, 'children'>) {
  parent.children = parent.children.flatMap((child): Element['children'] => {
    if (child.type === 'element' && child.tagName !== 'code') visit(child)
    if (child.type !== 'text' || !child.value.includes(':icon-')) return [child]
    return splitIcons(child.value).map((piece) =>
      typeof piece === 'string'
        ? { type: 'text', value: piece }
        : { type: 'element', tagName: 'text-icon', properties: piece, children: [] })
  })
}
