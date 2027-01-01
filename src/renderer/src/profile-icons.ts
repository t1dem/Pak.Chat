import type { IconNode } from 'lucide-react'
import data from './profile-icons.json'

// Written by scripts/profile-icons.mjs, where the list can be changed.
const icons = data as unknown as Record<string, { node: IconNode; words: string } | undefined>

export const iconNames = Object.keys(icons)
export const iconNode = (name: string) => (icons[name] ?? icons['user-round'])?.node ?? []

/** Icons whose name or meaning has words that begin like those of the query. */
export function findIcons(query: string) {
  const words = query.toLowerCase().split(/[\s-]+/).filter(Boolean)
  return iconNames.filter((name) => {
    const known = icons[name]?.words.split(' ') ?? []
    return words.every((word) => known.some((text) => text.startsWith(word)))
  })
}
