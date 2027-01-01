import { expect, test } from 'vitest'
import { arrangeWith, type Place, placeOf, sortIntoSections } from '../src/renderer/src/chat-list'
import { type Arrangement, type ChatSummary, everyChat } from '../src/shared/types'

const now = new Date(2027, 0, 10, 12).getTime()
const daysAgo = (days: number) => new Date(2027, 0, 10 - days, 9).getTime()
const chat = (title: string, days: number, more: Partial<ChatSummary> = {}): ChatSummary => ({
  id: title, title, isBranch: false, provider: 'claude', created: daysAgo(days), updated: daysAgo(days), archived: false, unread: false, running: false, ...more,
})
const chats = [
  chat('b', 0), chat('a', 1, { provider: 'chatgpt' }), chat('week', 6), chat('month', 29), chat('old', 60),
  chat('archived', 0, { archived: true, pinnedAt: 1 }), chat('pinned', 40, { pinnedAt: 1 }),
]
const list = (filter: Partial<typeof everyChat>) =>
  sortIntoSections(chats, { ...everyChat, ...filter }, now).groups.map(({ name, chats }) => [name, ...chats.map(({ id }) => id)].filter(Boolean).join(' '))

test('the filter picks chats and leaves the pinned ones alone', () => {
  expect(list({})).toEqual(['b a week month old'])
  expect(list({ status: 'archived' })).toEqual(['archived'])
  expect(sortIntoSections(chats, { ...everyChat, status: 'archived' }, now).pinned.map(({ id }) => id)).toEqual(['pinned'])
})

test('chats are sorted and grouped', () => {
  expect(list({ status: 'all' })).toEqual(['b archived a week month old'])
  expect(list({ group: 'date' })).toEqual(['Today b', 'Yesterday a', 'Last 7 days week', 'Last 30 days month', 'Older old'])
  expect(list({ group: 'provider' })).toEqual(['Claude b week month old', 'ChatGPT a'])
})

/** What the app keeps and sends back. */
const kept = (chats: ChatSummary[], { pinned, others = [] }: Arrangement) => chats.map((chat) => ({
  ...chat,
  pinnedAt: pinned.includes(chat.id) ? now - pinned.indexOf(chat.id) : chat.archived ? chat.pinnedAt : undefined,
  position: others.includes(chat.id) ? now - others.indexOf(chat.id) : undefined,
}))
const shown = (chats: ChatSummary[], filter = everyChat) => {
  const { pinned, groups } = sortIntoSections(chats, filter, now)
  return [pinned, ...groups.map((group) => group.chats)].map((rows) => rows.map(({ id }) => id).join(' ')).join(' | ')
}
const drag = (from: ChatSummary[], id: string, section: Place['section'], index: number, filter = everyChat) =>
  kept(from, arrangeWith(from, filter, id, { section, index }))

test('chats are pinned and sorted by dragging', () => {
  const pinned = drag(chats, 'old', 'pinned', 0)
  expect(shown(pinned)).toBe('old pinned | b a week month')
  const sorted = drag(pinned, 'b', 'chats', 2)
  expect(shown(sorted)).toBe('old pinned | a week b month')
  expect(shown(drag(sorted, 'old', 'chats', 1))).toBe('pinned | a old week b month')
  // An answer moves no chat, and a new one comes first.
  const later = [...sorted.map((chat) => (chat.id === 'month' ? { ...chat, updated: now + 5 } : chat)), { ...chat('new', 0), created: now + 9 }]
  expect(shown(later)).toBe('old pinned | new a week b month')
})

test('unpinning a chat into its usual place keeps the sorting by activity', () => {
  const place = placeOf(chats.map((chat) => (chat.id === 'pinned' ? { ...chat, pinnedAt: undefined } : chat)), everyChat, 'pinned')
  expect(place).toEqual({ section: 'chats', index: 4 })
  expect(arrangeWith(chats, everyChat, 'pinned', { section: 'chats', index: 4 })).toEqual({ pinned: [], others: undefined })
})

test('a chat is sorted within its group', () => {
  const filter = { ...everyChat, group: 'provider' as const }
  expect(shown(drag(chats, 'old', 'chats', 1, filter), filter)).toBe('pinned | b old week month | a')
})
