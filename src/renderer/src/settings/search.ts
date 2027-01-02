import { packName, speechPacks } from '@shared/speech'
import type { SettingsPage } from '../store'

/** A setting that the search finds. `words` are other names for it. Its title is also the `data-setting` of its place on the page. */
type Item = { page: SettingsPage; title: string; words?: string }

const items: Item[] = [
  { page: 'accounts', title: 'Accounts', words: 'sign in log in login out email subscription plan' },
  { page: 'accounts', title: 'Claude', words: 'anthropic console sso limits sign in account email install claude code' },
  { page: 'accounts', title: 'ChatGPT', words: 'openai codex limits sign in account email install' },
  { page: 'usage', title: 'Usage', words: 'cost tokens money price spending statistics' },
  { page: 'profiles', title: 'Profiles', words: 'new profile name icon switch' },
  { page: 'chat', title: 'Chat' },
  { page: 'chat', title: 'Send messages with', words: 'return enter key new line' },
  { page: 'chat', title: 'Messages sent during an answer', words: 'steer queue follow up' },
  { page: 'chat', title: 'Reading other chats', words: 'privacy memory history' },
  { page: 'dictation', title: 'Dictation', words: 'microphone voice speech language' },
  { page: 'dictation', title: 'Language you speak', words: 'dictation voice' },
  ...speechPacks.map((pack): Item => ({ page: 'dictation', title: packName(pack), words: 'dictation language download' })),
  { page: 'archive', title: 'Archive', words: 'archived chats restore unarchive delete' },
  { page: 'appearance', title: 'Appearance', words: 'look' },
  { page: 'appearance', title: 'Theme', words: 'dark light system mode color' },
  { page: 'appearance', title: 'Size of text and buttons', words: 'zoom font bigger smaller scale' },
  { page: 'appearance', title: 'Streamer mode', words: 'hide private privacy emails chat titles profile names stream screen' },
  { page: 'shortcuts', title: 'Shortcuts', words: 'keyboard keys hotkeys' },
  ...['New chat', 'Search chats', 'Previous chat', 'Next chat', 'Show or hide the sidebar', 'Settings', 'Send', 'New line', 'Stop the answer', 'Larger', 'Smaller', 'Actual size']
    .map((title): Item => ({ page: 'shortcuts', title, words: 'shortcut key' })),
  { page: 'about', title: 'About', words: 'version pak chat claude code codex' },
  { page: 'about', title: 'Log', words: 'show errors report problem bug' },
]

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function rankOf(title: string, query: string, words: string[]) {
  if (title === query) return 4
  if (title.startsWith(query)) return 3
  if (title.includes(query)) return 2
  return words.every((word) => title.includes(word)) ? 1 : 0
}

/** Every word has to be in the title, in another name of the setting, or in the name of its page. The best titles come first. */
export function searchSettings(text: string) {
  const query = plain(text).trim().replace(/\s+/g, ' ')
  if (!query) return []
  const words = query.split(' ')
  return items
    .filter((item) => words.every((word) => plain(`${item.title} ${item.page} ${item.words ?? ''}`).includes(word)))
    .map((item) => ({ item, rank: rankOf(plain(item.title), query, words) }))
    .sort((a, b) => b.rank - a.rank)
    .map(({ item }) => item)
}
