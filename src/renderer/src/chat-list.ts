import { type ChatFilter, type ChatSummary, providerNames, providers } from '@shared/types'

const byActivity = (a: ChatSummary, b: ChatSummary) => b.updated - a.updated

/** The chats in use, the pinned ones first. */
export function listChats(chats: ChatSummary[]) {
  const shown = chats.filter((chat) => !chat.archived).sort(byActivity)
  return [...shown.filter((chat) => chat.pinned), ...shown.filter((chat) => !chat.pinned)]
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
  const isPinned = (chat: ChatSummary) => chat.pinned && !chat.archived
  const rest = chats.filter((chat) => !isPinned(chat))
  const shown = rest
    .filter((chat) => filter.status === 'all' || chat.archived === (filter.status === 'archived'))
    .sort(byActivity)
  return {
    pinned: chats.filter(isPinned).sort(byActivity),
    groups: group(shown, filter.group, now).filter((item) => item.chats.length),
    /** False when there is nothing that any filter could show. */
    hasChats: rest.length > 0,
  }
}
