import { expect, test } from 'vitest'
import { sortIntoSections } from '../src/renderer/src/chat-list'
import { type ChatSummary, everyChat } from '../src/shared/types'

const now = new Date(2027, 0, 10, 12).getTime()
const daysAgo = (days: number) => new Date(2027, 0, 10 - days, 9).getTime()
const chat = (title: string, days: number, more: Partial<ChatSummary> = {}): ChatSummary => ({
  id: title, title, isBranch: false, provider: 'claude', updated: daysAgo(days), pinned: false, archived: false, unread: false, running: false, ...more,
})
const chats = [
  chat('b', 0), chat('a', 1, { provider: 'chatgpt' }), chat('week', 6), chat('month', 29), chat('old', 60),
  chat('archived', 0, { archived: true, pinned: true }), chat('pinned', 40, { pinned: true }),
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
