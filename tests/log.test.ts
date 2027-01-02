import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { z } from 'zod'
import { errorText, log, logEmptyAnswer, openLog, understand } from '../src/main/log'

const start = (content?: string) => {
  const path = join(mkdtempSync(join(tmpdir(), 'pak-log-')), 'test.log')
  if (content) writeFileSync(path, content)
  openLog(path)
  return () => readFileSync(path, 'utf8')
}

test('the log does not tell who the user is', () => {
  const read = start()
  log(`${homedir()}/x and /Users/jane/y of jane.doe@mail.example.com at https://example.com/a?token=secret1 with Bearer secret2 and sk-secret3`)
  expect(read()).toContain('~/x and ~/y of [email] at https://example.com/a with [key] and [key]')
})

test('an error is described without the names of files and the text that was read', () => {
  const missing = (() => { try { readFileSync('/private-name.txt') } catch (error) { return errorText(error) } })()
  expect(missing).toBe('Error: ENOENT open')
  const broken = (() => { try { JSON.parse('private words') } catch (error) { return errorText(error) } })()
  expect(broken).toBe('SyntaxError')
})

test('a message in a new form is logged once and without its content', () => {
  const read = start()
  const schema = z.discriminatedUnion('type', [z.object({ type: z.literal('text'), text: z.string() })])
  for (let i = 0; i < 2; i++) expect(understand('claude', 'text', schema, { type: 'text', words: 'private' })).toBeUndefined()
  expect(understand('claude', 'news', schema, { type: 'news', text: 'private' })).toBeUndefined()
  logEmptyAnswer('claude', 'opus')
  expect(read().match(/“text”/g)).toHaveLength(1)
  expect(read()).toContain('text (expected string)')
  expect(read()).toContain('without any text. Not used so far: news')
  expect(read()).not.toContain('private')
})

test('a large log loses its older half', () => {
  const read = start('old line\n'.repeat(600_000))
  log('new')
  expect(read().length).toBeLessThan(2_600_000)
  expect(read()).toMatch(/^old line\n/)
  expect(read()).toMatch(/ {2}new\n$/)
})
