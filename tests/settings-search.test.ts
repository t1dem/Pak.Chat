import { expect, test } from 'vitest'
import { searchSettings } from '../src/renderer/src/settings/search'

const titles = (query: string) => searchSettings(query).map(({ title }) => title)

test('settings are found by their title, other names and page', () => {
  expect(titles('theme')[0]).toBe('Theme')
  expect(titles('dark')).toEqual(['Theme'])
  expect(titles('hide email')).toEqual(['Streamer mode'])
  expect(titles('appearance')).toEqual(['Appearance', 'Theme', 'Size of text and buttons', 'Streamer mode'])
  expect(titles('  ')).toEqual([])
  expect(titles('qwerty')).toEqual([])
})
