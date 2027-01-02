import { expect, test } from 'vitest'
import { chatId, handoffSources, type ModelChoice, modelName } from '../src/shared/types'
import { readMessages } from '../src/main/chat/tools-server'
import { describeMissed } from '../src/main/chat/handoff'
import { readTitle } from '../src/main/chat/titles'
import { claudePage } from '../src/main/agents/claude-connection'
import { explainError } from '../src/main/chat/errors'
import { toCell, toCsv, toMarkdown } from '../src/renderer/src/files/export'
import { readPages, readSheets, readSlides } from '../src/renderer/src/files/preview'
import { readRtf } from '../src/renderer/src/files/rtf'
import { fixHeights, hideUnfinished, normalizeMath, readSource, removeIcons, splitBlocks, splitIcons, splitQuotes } from '../src/renderer/src/text'

test('formulas in every notation become one', () => {
  expect(normalizeMath(String.raw`Energy \(E = mc^2\) and $x_1$.`)).toBe('Energy $$E = mc^2$$ and $$x_1$$.')
  expect(normalizeMath('\\[\n\\frac{a}{b}\n- c\n\\]')).toBe('$$\n\\frac{a}{b} - c\n$$')
  expect(normalizeMath('> \\[ a \\]')).toBe('> $$\n> a\n> $$')
})

test('prices and code are not formulas', () => {
  for (const text of ['It costs $5 and $10.', '`$x$` stays', '```sh\necho $HOME $PATH\n```', String.raw`\$5`]) {
    expect(normalizeMath(text)).toBe(text)
  }
})

test('blocks stay separate, except inside HTML', () => {
  expect(splitBlocks('One\n\n- a\n- b\n\n```js\n\n1\n```')).toHaveLength(3)
  expect(splitBlocks('One\n\n<details>\n\nTwo\n\n</details>')).toHaveLength(2)
})

test('icons are found in the text and left out of a copy', () => {
  expect(splitIcons('Go :icon-rocket: at 10:30:45')).toEqual(['Go ', { name: 'rocket' }, ' at 10:30:45'])
  expect(removeIcons('- :icon-rocket: Go\n| :icon-circle-check: | :icon-x: |')).toBe('- Go\n| ✓ | ✗ |')
})

test('an icon or a visual appears only when it is complete', () => {
  expect(hideUnfinished('Text :icon-roc')).toBe('Text ')
  expect(hideUnfinished('Text\n\n```visual\n<p>1')).toBe('Text\n')
  const whole = 'A\n\n```visual\n<p>1</p>\n```\n\nB'
  expect(hideUnfinished(whole)).toBe(whole)
  expect(hideUnfinished('```js\nlet a')).toBe('```js\nlet a')
})

test('a visual cannot ask for the height of its own frame', () => {
  expect(fixHeights('<div class="h-50vh" style="height:50vh;min-height:100dvh">')).toBe('<div class="h-50vh" style="height:300px;min-height:600px">')
})

test('quotes are told apart from the note', () => {
  expect(splitQuotes('> a\n> b\nnote')).toEqual([{ isQuote: true, text: 'a\nb' }, { isQuote: false, text: 'note' }])
})

test('tables keep special characters and exact numbers', () => {
  const table = { header: ['A', 'B'], rows: [['1,5', 'x|y']] }
  expect(toCsv(table)).toBe('A,B\r\n"1,5",x|y')
  expect(toMarkdown(table)).toBe('| A | B |\n| --- | --- |\n| 1,5 | x\\|y |')
  expect(['12.5', '-3', '007', '1234567890123456'].map(toCell)).toEqual([12.5, -3, '007', '1234567890123456'])
})

test('RTF text survives code pages and Unicode', () => {
  const source = String.raw`{\rtf1\ansi\ansicpg1251{\fonttbl\f0 Arial;}\f0 \'cf\'f0\'e8\'e2\'e5\'f2\par \u8364? ok \{x\}}`
  expect(readRtf(source)).toBe('Привет\n€ ok {x}')
})

test('a title needs both lines', () => {
  expect(readTitle('«Borsch recipe»\nclear')).toEqual({ title: 'Borsch recipe', isClear: true })
  expect(readTitle('Sure, here is your answer')).toBeUndefined()
})

test('only Claude pages open during sign-in', () => {
  expect(claudePage('https://claude.ai/oauth?x=1\n')).toBe('https://claude.ai/oauth?x=1')
  for (const url of ['http://claude.ai', 'https://claude.ai.example.com', 'https://a@claude.ai', 'file:///etc']) {
    expect(claudePage(url)).toBeUndefined()
  }
})

const message = (number: number, text: string) => ({
  number, role: number % 2 ? 'user' as const : 'assistant' as const, parts: [{ type: 'text' as const, text }], files: [],
})

test('a long history keeps the first request and the latest messages', () => {
  const messages = Array.from({ length: 40 }, (_, index) => message(index + 1, `m${index + 1} ${'x'.repeat(5000)}`))
  const text = describeMissed(messages, [])
  expect(text.length).toBeLessThan(70_000)
  for (const shown of ['m1 ', 'm39 ', 'm40 ']) expect(text).toContain(shown)
  expect(text).toContain('#5')
  expect(text).not.toContain('m5 ')
})

test('old messages are read in parts', () => {
  const messages = Array.from({ length: 12 }, (_, index) => message(index + 1, `m${index + 1} ${'x'.repeat(5000)}`))
  expect(readMessages(messages, {})).toContain('m12 ')
  expect(readMessages(messages, {})).not.toContain('m1 ')
  expect(readMessages(messages, { from: 1, to: 2 })).toContain('m2 ')
  expect(readMessages(messages, { from: 99 })).toBe('There are only 12 messages.')
})

test('a link named after its site is a source', () => {
  for (const name of ['moyo', 'Moyo.ua', 'www.moyo.ua']) expect(readSource(name, 'https://www.moyo.ua/a')).toBe('moyo')
  expect(readSource('rozetka.com.ua', 'https://rozetka.com.ua/a')).toBe('rozetka')
  for (const name of ['Wikipedia', 'en.wikipedia.org']) expect(readSource(name, 'https://en.wikipedia.org/wiki/A')).toBe('wikipedia')
  for (const name of ['', 'Sony WH-CH720N', 'moy']) expect(readSource(name, 'https://www.moyo.ua/a')).toBeUndefined()
  expect(readSource('moyo', '#note')).toBeUndefined()
})

test('a handoff names the models whose answers the next one had not seen', () => {
  const user = { role: 'user', state: 'done', parts: [{ type: 'text', text: 'Hi' }] } as const
  const answer = (provider: ModelChoice['provider'], model: string, text = 'Hello') =>
    ({ role: 'assistant', state: 'done', parts: text ? [{ type: 'text' as const, text }] : [], choice: { provider, model } }) as const
  const path = [
    user, answer('claude', 'opus'), user, answer('claude', 'haiku'), user, answer('chatgpt', 'gpt'), user, answer('chatgpt', 'gpt-mini'),
    user, answer('claude', 'opus'), user, answer('chatgpt', 'gpt', ''), user, answer('claude', 'opus'),
  ].map((message) => ({ ...message, parts: [...message.parts] }))
  const sources = path.map((_, index) => handoffSources(path, index).map(({ model }) => model).join())
  expect(sources.filter((_, index) => index % 2)).toEqual(['', '', 'opus,haiku', '', 'gpt,gpt-mini', 'opus', ''])
})

test('a model that is no longer offered gets a readable name', () => {
  const ids = ['gpt-6-luna', 'gpt-6.3-astra', 'opus', 'claude-opus-5-5', 'claude-haiku-4-5-20251001', 'claude-fable-5-1[1m]']
  expect(ids.map(modelName)).toEqual(['GPT-6 Luna', 'GPT-6.3 Astra', 'Opus', 'Opus 5.5', 'Haiku 4.5', 'Fable 5.1'])
})

test('errors of the programs become something the user can act on', () => {
  const titles = {
    'You\'ve hit your session limit · resets 3pm (Europe/Kyiv)': 'You have reached your Claude limit\nIt resets 3pm (Europe/Kyiv). Until then you can continue with another model.',
    'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}': 'Claude is overloaded right now\nWait a minute, then retry.',
    'API Error: Unable to connect to API (ENOTFOUND)': 'Couldn’t reach Claude\nCheck your internet connection, then retry.',
    'API Error: 400 {"type":"error","error":{"message":"Model \\"x\\" is gone"}}': 'Claude couldn’t answer\nModel "x" is gone',
    '': 'Claude stopped unexpectedly\nRetry to get the answer.',
  }
  for (const [error, text] of Object.entries(titles)) expect(explainError('claude', error).text).toBe(text)
  expect(explainError('chatgpt', 'You\'ve hit your usage limit. Upgrade to Pro or try again in 3 hours 4 minutes.').text).toContain('It resets in 3 hours 4 minutes.')
  expect(explainError('claude', 'Not logged in · Please run /login').isSignedOut).toBe(true)
})

test('the text of a document is divided for its preview', () => {
  expect(readSheets('## Sheet: A\n\na,"b, ""c"""\n1,2\n\n## Sheet: B\n\nx')).toEqual([{ name: 'A', rows: [['a', 'b, "c"'], ['1', '2']] }, { name: 'B', rows: [['x']] }])
  expect(readSheets('a;b\n1,5;2')).toEqual([{ name: '', rows: [['a', 'b'], ['1,5', '2']] }])
  expect(readPages('[Page 1]\nOne\n\n[Page 2, shown in image 1]\nTwo')).toEqual([{ number: '1', image: undefined, text: 'One' }, { number: '2', image: 1, text: 'Two' }])
  expect(readSlides('## Slide 1\n\nHi\n\n## Slide 2\n\nYo\n[Image 1 is on slide 2]')).toEqual([{ number: '1', text: 'Hi', images: [] }, { number: '2', text: 'Yo', images: [1] }])
})

test('ids of chats are found right next to each other and to words', () => {
  const id = 'f04b263c-50f0-4577-821c-92de693f5f15'
  expect(`${id}${id}ab`.split(chatId)).toEqual(['', id, '', id, 'ab'])
  expect(`ab1${id}`.split(chatId)).toEqual(['ab1', id, ''])
})
