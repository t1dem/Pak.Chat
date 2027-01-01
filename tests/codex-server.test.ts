import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { z } from 'zod'

type Handlers = { line: (line: string) => void; end: (error: string) => void }

/** Every program that was started. Each answers all requests, except those that the test holds back. */
const tools = vi.hoisted(() => [] as { handlers: Handlers; isStopped: boolean }[])
const held = vi.hoisted(() => new Set<string>())

vi.mock('../src/main/agents/tool', () => ({
  parseLine: (line: string): unknown => JSON.parse(line),
  Tool: class {
    isStopped = false
    constructor(_provider: string, _args: string[], _folders: object, readonly handlers: Handlers) {
      tools.push(this)
    }
    write({ id, method }: { id?: number; method: string }) {
      if (id && !held.has(method)) queueMicrotask(() => this.handlers.line(JSON.stringify({ id, result: {} })))
    }
    stop() {
      this.isStopped = true
    }
  },
}))

const { createCodexServer } = await import('../src/main/agents/codex-server')

const onSignInEnd = vi.fn()
const start = () => createCodexServer({ work: '', claude: '', codex: '', programs: '', own: () => undefined }, onSignInEnd)
const later = () => vi.advanceTimersByTimeAsync(10 * 60_000)

beforeEach(() => {
  vi.useFakeTimers()
  tools.length = 0
  held.clear()
  onSignInEnd.mockClear()
})
afterEach(() => void vi.useRealTimers())

test('an unused server stops, and the next request starts another one', async () => {
  const server = start()
  await server.request('account/read', {}, z.unknown())
  await later()
  expect(tools[0]?.isStopped).toBe(true)

  await server.request('account/read', {}, z.unknown())
  const exit = vi.fn()
  server.threads.set('thread', { notify() {}, exit })
  // The first one ends only now, which is no news for the second.
  tools[0]?.handlers.end('')
  expect(exit).not.toHaveBeenCalled()
  expect(server.threads.size).toBe(1)
  expect(tools).toHaveLength(2)
})

test('a server stays while a chat, a request or a sign-in needs it', async () => {
  const server = start()
  server.threads.set('thread', { notify() {}, exit() {} })
  await server.request('account/read', {}, z.unknown())
  await later()
  expect(tools[0]?.isStopped).toBe(false)
  server.threads.clear()

  held.add('model/list')
  const models = server.request('model/list', {}, z.unknown()).catch(() => {})
  await later()
  expect(tools[0]?.isStopped).toBe(false)
  tools[0]?.handlers.line(JSON.stringify({ id: 3, result: {} }))
  await models

  await server.request('account/login/start', {}, z.unknown())
  await later()
  expect(tools[0]?.isStopped).toBe(false)
  tools[0]?.handlers.line(JSON.stringify({ method: 'account/login/completed', params: {} }))
  expect(onSignInEnd).toHaveBeenCalledOnce()
  await later()
  expect(tools[0]?.isStopped).toBe(true)
})
