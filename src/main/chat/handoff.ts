import { messageText, type FileRef, type Message } from '@shared/types'

/** About 16,000 tokens, the amount T3 Code hands over. */
const budget = 64_000
/** Text of a new message's files that goes along at once. The model opens the rest when it needs it. */
const fileBudget = 120_000

export type NumberedMessage = Pick<Message, 'role' | 'parts' | 'files'> & { number: number }

const label = ({ number, role, files }: NumberedMessage) => {
  const names = files.map((file) => file.name).join(', ')
  return `[#${number} ${role}${names ? `, attached: ${names}` : ''}]`
}

const cut = (text: string, limit: number, hint: string) =>
  text.length <= limit ? text : `${text.slice(0, limit)}\n[… ${text.length - limit} more characters. ${hint}]`

export const formatMessage = (message: NumberedMessage) => `${label(message)}\n${messageText(message)}`

/**
 * Describes the part of a chat the model has not seen. The latest exchange and the first request
 * matter most, so they go in first, and then the rest from the newest to the oldest while there is room.
 */
export function describeMissed(messages: NumberedMessage[], files: FileRef[]) {
  const missed = messages.filter((message) => message.files.length || messageText(message))
  if (!missed.length) return ''
  const first = missed.find(({ role }) => role === 'user')
  const order = new Set([
    missed.findLast(({ role }) => role === 'user'), missed.findLast(({ role }) => role === 'assistant'), first,
    ...missed.toReversed(),
  ])
  const chosen = new Map<number, string>()
  let left = budget
  for (const message of order) {
    if (!message) continue
    const text = cut(formatMessage(message), budget / 4, `read_messages shows all of message #${message.number}`)
    if (text.length > left) continue
    left -= text.length
    chosen.set(message.number, text)
  }
  const omitted = missed.filter(({ number }) => !chosen.has(number)).map(({ number }) => `#${number}`)
  const names = [...new Set(files.map((file) => file.name))]
  return [
    '<earlier_messages>',
    'These messages of this chat came before the user\'s new message, and you have not seen them. Another model may have written the answers.',
    ...missed.flatMap(({ number }) => chosen.get(number) ?? []),
    omitted.length > 0 && `Left out for length: ${omitted.join(', ')}. read_messages shows them.`,
    names.length > 0 && `Files in this chat, which open_file opens: ${names.join(', ')}`,
    '</earlier_messages>',
  ].filter(Boolean).join('\n\n')
}

/** The text a new message sends to the model, with its files. */
export function describeMessage(text: string, files: { name: string; text: string; path?: string }[]) {
  let left = fileBudget
  const blocks = files.filter((file) => file.text || file.path).map((file) => {
    if (file.path) return `[File: ${file.name}, at ${file.path}]`
    const shown = cut(file.text, left, `open_file shows the rest from offset ${left}`)
    left = Math.max(0, left - file.text.length)
    return `[File: ${file.name}]\n${shown}\n[End of file]`
  })
  return [...blocks, text].filter(Boolean).join('\n\n')
}
