import { expect, test } from 'vitest'
import { createChunker } from '../src/main/chat/chunker'

/** Feeds the text one character at a time, far enough apart that only the boundaries matter. */
function parts(text: string) {
  const chunker = createChunker()
  const found: string[] = []
  let shown = 0
  for (const [index, character] of [...text].entries()) {
    chunker.append(character, index * 500)
    if (!chunker.check(index * 500)) continue
    found.push(chunker.visibleText.slice(shown))
    shown = chunker.visibleText.length
  }
  return shown < text.length ? [...found, text.slice(shown)] : found
}

test('paragraphs appear whole', () => {
  expect(parts('One.\nStill one.\n\nTwo.')).toEqual(['One.\nStill one.\n\n', 'Two.'])
})

test('a heading waits for its text', () => {
  expect(parts('Start.\n\n## Plan\n\nText.\n\n**Result:**\n\nEnd.')).toEqual(['Start.\n\n', '## Plan\n\nText.\n\n', '**Result:**\n\nEnd.'])
})

test('list items appear one by one', () => {
  expect(parts('1. One\n2. Two\n   more\n3. Three')).toEqual(['1. One\n', '2. Two\n   more\n', '3. Three'])
})

test('a code block appears whole', () => {
  expect(parts('Code:\n\n```swift\nlet a = 1\n\n- b\n```\nAfter.')).toEqual(['Code:\n\n```swift\nlet a = 1\n\n- b\n```\n', 'After.'])
})

test('parts are at least 400 ms apart, and held text appears after a pause', () => {
  const chunker = createChunker()
  chunker.append('a\n\n', 0)
  expect(chunker.check(0)).toBe(true)
  chunker.append('b\n\n', 300)
  expect(chunker.check(300)).toBe(false)
  expect(chunker.check(400)).toBe(true)
  chunker.append('Unfinished', 500)
  expect(chunker.check(1200)).toBe(false)
  expect(chunker.check(1300)).toBe(true)
  expect(chunker.visibleText).toBe('a\n\nb\n\nUnfinished')
})
