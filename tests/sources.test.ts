import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import { expect, test } from 'vitest'
import { readTitles, rehypeSources, sourceName } from '../src/renderer/src/Sources'
import { hideUnfinished } from '../src/renderer/src/text'

/** Sources as {name}, other links as <text>. */
const read = (text: string) => renderToStaticMarkup(createElement(ReactMarkdown, {
  rehypePlugins: [rehypeSources],
  components: { a: ({ node, children }) => (node?.properties.dataSource ? `{${node.properties.dataSource}}` : ['<', children, '>']) },
  children: text.replace(/\]\((\w)\)/g, '](https://www.$1.com/page)'),
})).replaceAll('&lt;', '<').replaceAll('&gt;', '>').replace(/<\/?(p|strong)>/g, '').trim()

test('a link after a sentence is a source', () => {
  expect(read('Рекорд $360,83. [Источник: 9to5Mac](a).')).toBe('Рекорд $360,83. {9to5Mac}')
  expect(read('Без удара. [Украинская правда](a)')).toBe('Без удара. {Украинская правда}')
  expect(read('Up 24%. [9to5Mac](a) Then it fell.')).toBe('Up 24%. {9to5Mac} Then it fell.')
  expect(read('**Up 24%.** [9to5Mac](a)')).toBe('Up 24%. {9to5Mac}')
  expect(read('Up 24% ([9to5Mac](a), [SEC](b)).')).toBe('Up 24% {9to5Mac} {SEC}.')
  expect(read('Источники: [отчёт за 2022](a), [2023](b) и [2024](c).')).toBe('Источники: {отчёт за 2022} {b.com} {c.com}')
  expect(read('[Подробнее об архитектуре](a).')).toBe('{Подробнее об архитектуре}')
})

test('a link that is part of a sentence stays a link', () => {
  for (const text of ['Амбушюры [снимаются поворотом](a), так что', 'Скачай с [nodejs.org](a).', '[GitHub](a) хранит код.', 'Хорошо. [GitHub](a) — это сайт.', '**Цена:** [4 199 ₴ в Comfy](a), дешевле нет']) {
    expect(read(text)).toBe(text.replace(/\[(.+?)\]\(a\)/, '<$1>').replaceAll('**', ''))
  }
  expect(read('- [Rust Book](a)\n- [Docs](b)')).toContain('<Rust Book>')
})

test('a source is called like its site when its text says nothing', () => {
  for (const text of ['Источник', '1', 'https://www.sec.gov/a']) expect(sourceName(text, 'https://www.sec.gov/a')).toBe('sec.gov')
  expect(sourceName('Источник — отчётность Apple', 'https://www.sec.gov/a')).toBe('отчётность Apple')
})

test('titles belong to pages, whatever marks the address has', () => {
  const titles = readTitles([{ type: 'search', id: '1', state: 'done', query: '', results: [{ title: 'Apple', url: 'https://www.a.com/b/?utm_source=openai' }] }])
  expect([...titles]).toEqual([['a.com/b', 'Apple']])
})

test('a link is shown when it is complete', () => {
  for (const text of ['Up. [9to', 'Up. [9to5Mac]', 'Up. [9to5Mac](https://9to5']) expect(hideUnfinished(text)).toBe('Up. ')
  expect(hideUnfinished('Up. [9to5Mac](https://a.com)')).toBe('Up. [9to5Mac](https://a.com)')
  expect(hideUnfinished('```js\nconst a = [1, 2')).toBe('```js\nconst a = [1, 2')
})
