import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname } from 'node:path'
import { type Provider, toolNames } from '@shared/types'
import { z } from 'zod'

/** Half of the log goes when it gets larger than this. */
const largest = 5_000_000
const longest = 1000

let file: string | undefined
let size = 0
let last = { text: '', time: 0 }

export function openLog(path: string) {
  file = path
  size = statSync(path, { throwIfNoEntry: false })?.size ?? 0
}

/** People send this file to others, so it must not tell who they are, and nothing in it may open an account. */
const clean = (text: string) => text
  .replaceAll(homedir(), '~')
  .replace(/\/Users\/[^/\s]+/g, '~')
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
  .replace(/(https?:\/\/[^\s"'?#]+)[?#][^\s"']*/g, '$1')
  .replace(/\b(Bearer\s+|sk-|eyJ)[\w.~+/=-]+/gi, '[key]')
  .replace(/[\w-]{40,}/g, '[key]')

/**
 * Writes down what went wrong. Without a file, as in tests, it does nothing. Never pass it anything from a chat:
 * no messages, answers, titles, searches or names of files.
 */
export function log(text: string) {
  if (!file) return
  const now = Date.now()
  // The same thing over and over, such as in a loop, would push out everything else.
  if (text === last.text && now - last.time < 60_000) return
  last = { text, time: now }
  // Swedish dates are written from the year down to the second.
  const entry = `${new Date(now).toLocaleString('sv')}  ${clean(text).slice(0, longest).trim().replace(/\n/g, '\n    ')}\n`
  try {
    mkdirSync(dirname(file), { recursive: true })
    if (size > largest) {
      const kept = readFileSync(file, 'utf8').slice(-largest / 2)
      writeFileSync(file, kept.slice(kept.indexOf('\n') + 1))
      size = statSync(file).size
    }
    appendFileSync(file, entry)
    size += Buffer.byteLength(entry)
  } catch {
    // A full disk must not stop the app because of its log.
  }
}

const mismatch = (error: z.ZodError) =>
  error.issues.slice(0, 3).map((issue) => `${issue.path.join('.') || 'all of it'} (${'expected' in issue ? `expected ${issue.expected}` : issue.code})`).join(', ')

/** What an error says, without what could be a part of a chat: names of files, and text that couldn't be read. */
export function errorText(error: unknown, withStack = false): string {
  if (!(error instanceof Error)) return typeof error
  const { code, syscall, errstr } = error as NodeJS.ErrnoException & { errstr?: string }
  const cause = error.cause instanceof Error ? `, because of ${errorText(error.cause)}` : ''
  const message = error instanceof z.ZodError ? `didn’t fit: ${mismatch(error)}`
    : typeof code === 'string' ? `${code} ${syscall ?? errstr ?? ''}`.trim()
    : error instanceof SyntaxError ? '' : error.message
  const stack = withStack ? error.stack?.split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 6).map((line) => `\n${line.trim()}`).join('') : ''
  return [error.name, message].filter(Boolean).join(': ') + cause + (stack ?? '')
}

/** What the programs have said that the app has no use for. Most of it is normal, so it is only told with an answer that is missing. */
const unused = new Map<Provider, Set<string>>()
const mismatches = new Set<string>()

export function noteUnused(provider: Provider, kind: string) {
  const kinds = unused.get(provider) ?? new Set()
  unused.set(provider, kinds.size < 100 ? kinds.add(kind.slice(0, 60)) : kinds)
}

export const logEmptyAnswer = (provider: Provider, model: string) =>
  log(`${toolNames[provider]} ended an answer of ${model} without any text. Not used so far: ${[...(unused.get(provider) ?? [])].join(', ') || 'nothing'}`)

/** Reads what a program has said. Something that no longer looks as expected is logged once, without its content. */
export function understand<T>(provider: Provider, kind: string, schema: z.ZodType<T>, value: unknown): T | undefined {
  const { data, error } = schema.safeParse(value)
  if (!error) return data
  if (error.issues.some((issue) => issue.code === 'invalid_union' && issue.discriminator !== undefined)) return void noteUnused(provider, kind)
  const text = `${toolNames[provider]} has sent “${kind.slice(0, 60)}” in a form that the app can’t read: ${mismatch(error)}`
  if (mismatches.has(text)) return
  mismatches.add(text)
  log(text)
}

/** What a program calls its message. */
export const kindOf = (value: unknown) =>
  typeof value === 'object' && value && 'type' in value && typeof value.type === 'string' ? value.type : 'no type'
