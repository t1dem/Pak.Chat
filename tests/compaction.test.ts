import { expect, test, vi } from 'vitest'
import type { AgentEvent } from '../src/main/agents/agent'

/** Takes the place of Claude Code. The test says what it prints. */
const program = vi.hoisted(() => ({ print: (_: object) => {} }))
vi.mock('../src/main/agents/tool', () => ({
  parseLine: JSON.parse,
  Tool: class {
    constructor(_: string, __: string[], ___: object, handlers: { line: (line: string) => void }) {
      program.print = (message) => handlers.line(JSON.stringify(message))
    }
    write() {}
    stop() {}
  },
}))

const { startClaude } = await import('../src/main/agents/claude')
const { startCodex } = await import('../src/main/agents/codex')
const { addStep } = await import('../src/main/agents/agent')

const steps = (events: AgentEvent[]) => events.flatMap((event) => (event.type === 'step' ? [event.step] : []))
const start = { start: { kind: 'fresh' } as const, systemPrompt: '' }

// The messages of both are as Claude Code 2.1.358 and Codex 0.180.0 send them.
test('a compaction of Claude Code is one step with its sizes', () => {
  const events: AgentEvent[] = []
  startClaude({ ...start, choice: { provider: 'claude', model: 'haiku' }, onEvent: (event) => events.push(event) }, {} as never, () => {})
  program.print({ type: 'system', subtype: 'init', session_id: 's' })
  program.print({ type: 'system', subtype: 'status', status: 'requesting', uuid: 'a' })
  program.print({ type: 'system', subtype: 'status', status: 'compacting', uuid: 'b' })
  expect(steps(events)).toEqual([{ type: 'compaction', id: 'b', state: 'running' }])
  program.print({ type: 'system', subtype: 'status', status: null, compact_result: 'success', uuid: 'c' })
  program.print({ type: 'system', subtype: 'compact_boundary', uuid: 'd', compact_metadata: { trigger: 'auto', pre_tokens: 12_330, post_tokens: 820 } })
  expect(steps(events).reduce(addStep, [])).toEqual([{ type: 'compaction', id: 'b', state: 'done', before: 12_330, after: 820 }])

  program.print({ type: 'system', subtype: 'status', status: 'compacting', uuid: 'e' })
  program.print({ type: 'system', subtype: 'status', status: null, compact_result: 'failed', compact_error: 'too_few_groups', uuid: 'f' })
  expect(steps(events).at(-1)).toEqual({ type: 'compaction', id: 'e', state: 'failed' })
  // An answer ends even if Claude Code leaves out what it has used.
  program.print({ type: 'result', subtype: 'success', is_error: false })
  expect(events.at(-1)).toMatchObject({ type: 'end', state: 'done' })
})

test('a compaction of Codex is one step with its sizes, and costs nothing by itself', async () => {
  const events: AgentEvent[] = []
  const onSpent = vi.fn()
  const threads = new Map()
  const server = { threads, request: async (method: string) => (method === 'thread/start' ? { thread: { id: 't' } } : {}), stop() {} }
  const choice = { provider: 'chatgpt', model: 'gpt' } as const
  startCodex({ ...start, choice, onEvent: (event) => events.push(event) }, server as never, onSpent).send({ id: 'm', text: 'Hi', images: [] }, choice)
  await vi.waitFor(() => expect(threads.has('t')).toBe(true))
  const report = (totalTokens: number, size: number, inputTokens: number) => threads.get('t').notify('thread/tokenUsage/updated', {
    turnId: 'u', tokenUsage: { total: { totalTokens }, last: { totalTokens: size, inputTokens, cachedInputTokens: 0, outputTokens: 0 } },
  })
  threads.get('t').notify('turn/started', { turn: { id: 'u' } })
  report(48_646, 20_000, 20_000)
  threads.get('t').notify('item/started', { item: { type: 'contextCompaction', id: 'c' } })
  report(48_647, 8761, 0)
  threads.get('t').notify('item/completed', { item: { type: 'contextCompaction', id: 'c' } })
  expect(steps(events)).toEqual([{ type: 'compaction', id: 'c', state: 'running' }, { type: 'compaction', id: 'c', state: 'done', before: 20_000, after: 8761 }])
  expect(onSpent).toHaveBeenCalledTimes(1)
})
