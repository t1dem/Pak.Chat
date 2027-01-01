import { type Arrangement, type ChatFilter, type ChatSummary, providerNames, providers } from '@shared/types'

const byActivity = (a: ChatSummary, b: ChatSummary) => b.updated - a.updated
const isPinned = (chat: ChatSummary) => chat.pinnedAt !== undefined && !chat.archived
/** In the order they were put in. An answer doesn't move them. */
const listPinned = (chats: ChatSummary[]) => chats.filter(isPinned).sort((a, b) => (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0))

export const isSortedByHand = (chats: ChatSummary[]) => chats.some((chat) => chat.position !== undefined)

/** Sorted by hand, a chat stays where it is when it gets an answer, and new ones come first. */
function listOthers(chats: ChatSummary[]) {
  const place = (chat: ChatSummary) => chat.position ?? chat.created
  return chats.filter((chat) => !isPinned(chat)).sort(isSortedByHand(chats) ? (a, b) => place(b) - place(a) : byActivity)
}

/** The chats in use, the pinned ones first. */
export function listChats(chats: ChatSummary[]) {
  return [...listPinned(chats), ...chats.filter((chat) => !chat.archived && !isPinned(chat)).sort(byActivity)]
}

/** The start of a day, counted back from today. */
function dayStart(now: number, daysAgo: number) {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  day.setDate(day.getDate() - daysAgo)
  return day.getTime()
}

type Group = { name?: string; chats: ChatSummary[] }

function group(chats: ChatSummary[], by: ChatFilter['group'], now: number): Group[] {
  if (by === 'provider') {
    return [...providers, undefined].map((provider) => ({
      name: provider ? providerNames[provider] : 'Other', chats: chats.filter((chat) => chat.provider === provider),
    }))
  }
  if (by === 'date') {
    const days = [
      { name: 'Today', start: dayStart(now, 0) }, { name: 'Yesterday', start: dayStart(now, 1) },
      { name: 'Last 7 days', start: dayStart(now, 6) }, { name: 'Last 30 days', start: dayStart(now, 29) },
      { name: 'Older', start: -Infinity },
    ]
    const day = (chat: ChatSummary) => days.find(({ start }) => chat.updated >= start)
    return days.map((item) => ({ name: item.name, chats: chats.filter((chat) => day(chat) === item) }))
  }
  return [{ chats }]
}

/** What the sidebar shows. The filter leaves the pinned chats alone: they were put there to be at hand. */
export function sortIntoSections(chats: ChatSummary[], filter: ChatFilter, now = Date.now()) {
  const rest = listOthers(chats)
  const shown = rest.filter((chat) => filter.status === 'all' || chat.archived === (filter.status === 'archived'))
  return {
    pinned: listPinned(chats),
    groups: group(shown, filter.group, now).filter((item) => item.chats.length),
    /** False when there is nothing that any filter could show. */
    hasChats: rest.length > 0,
  }
}

const ids = (chats: ChatSummary[]) => chats.map(({ id }) => id)

export function arrangementOf(chats: ChatSummary[], isByHand = isSortedByHand(chats)): Arrangement {
  return { pinned: ids(listPinned(chats)), others: isByHand ? ids(listOthers(chats)) : undefined }
}

/** Where a chat stands in its section, or in its group when the chats are in groups. */
export type Place = { section: 'pinned' | 'chats'; index: number }

const move = (chats: ChatSummary[], chatId: string, section: Place['section']) =>
  chats.map((chat) => (chat.id === chatId ? { ...chat, pinnedAt: section === 'pinned' ? chat.pinnedAt ?? 0 : undefined } : chat))

/** The rows that a chat shares its section or group with. */
function rowsWith({ pinned, groups }: ReturnType<typeof sortIntoSections>, chatId: string) {
  return [pinned, ...groups.map((group) => group.chats)].find((rows) => rows.some((chat) => chat.id === chatId))
}

export function placeOf(chats: ChatSummary[], filter: ChatFilter, chatId: string): Place | undefined {
  const sections = sortIntoSections(chats, filter)
  const rows = rowsWith(sections, chatId)
  return rows && { section: rows === sections.pinned ? 'pinned' : 'chats', index: ids(rows).indexOf(chatId) }
}

/** Where a chat would stand among the ones that are not pinned, if nobody put it anywhere. */
export const usualPlaceOf = (chats: ChatSummary[], filter: ChatFilter, chatId: string) => placeOf(move(chats, chatId, 'chats'), filter, chatId)

/** What the sidebar shows with a chat in another place. */
export function sectionsWith(chats: ChatSummary[], filter: ChatFilter, chatId: string, place: Place) {
  const sections = sortIntoSections(move(chats, chatId, place.section), filter)
  const rows = rowsWith(sections, chatId)
  rows?.splice(place.index, 0, ...rows.splice(ids(rows).indexOf(chatId), 1))
  return sections
}

/** The arrangement with a chat in another place. */
export function arrangeWith(chats: ChatSummary[], filter: ChatFilter, chatId: string, place: Place): Arrangement {
  const sections = sectionsWith(chats, filter, chatId, place)
  const pinned = ids(sections.pinned)
  const moved = move(chats, chatId, place.section)
  const usual = usualPlaceOf(chats, filter, chatId)
  // An unpinned chat that lands where it belongs anyway is no reason to sort all of them by hand.
  if (place.section === 'pinned' || !usual || usual.index === place.index) return { pinned, others: arrangementOf(moved).others }
  const rows = ids(rowsWith(sections, chatId) ?? [])
  const next = rows[place.index + 1]
  const previous = rows[place.index - 1]
  // The filter can hide chats, so the place is the one next to a chat that is shown.
  const others = ids(listOthers(moved)).filter((id) => id !== chatId)
  others.splice(next ? others.indexOf(next) : previous ? others.indexOf(previous) + 1 : 0, 0, chatId)
  return { pinned, others }
}
