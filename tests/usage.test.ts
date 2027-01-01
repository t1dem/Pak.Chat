import { expect, test, vi } from 'vitest'
import { spentSince } from '../src/main/agents/claude'
import { startCodex } from '../src/main/agents/codex'
import { openDatabase } from '../src/main/db'
import { costOf, createUsage, type Prices, type Spent } from '../src/main/usage'

const prices: Prices = {
  haiku: { input: 0.1, output: 0.5, cache_read: 0.01, cache_write: 0.125 },
  gpt: { input: 2, output: 10, cache_read: 0.2, tiers: [{ input: 4, output: 15, cache_read: 0.4, tier: { type: 'context', size: 272_000 } }] },
}
const sum = (cost: ReturnType<typeof costOf>) => Object.values(cost ?? {}).reduce((a, b) => a + b, 0)

test('the prices add up to what Claude Code says itself', () => {
  const spent = { model: 'haiku', tokens: { input: 15_793, output: 1017, cacheRead: 3972, cacheWrite: 4065 }, searches: 1 }
  expect(sum(costOf('claude', spent, prices))).toBeCloseTo(0.01294052, 10)
  expect(costOf('claude', { ...spent, cost: 0.02 }, prices)).toMatchObject({ search: 0.01 })
  expect(sum(costOf('claude', { ...spent, model: 'new', cost: 0.02 }, prices))).toBeCloseTo(0.02, 10)
})

test('a long request has its own price, and an unknown model has none', () => {
  const tokens = { input: 300_000, output: 1000, cacheRead: 0, cacheWrite: 0 }
  expect(sum(costOf('chatgpt', { model: 'gpt', tokens }, prices))).toBeCloseTo(1.215, 10)
  expect(costOf('chatgpt', { model: 'other', tokens }, prices)).toBeUndefined()
})

test('a conversation that goes on counts only what is new', () => {
  const total = (input: number, costUSD: number) => ({ 'opus[1m]': { inputTokens: input, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, webSearchRequests: 0, costUSD } })
  expect(spentSince(total(10, 1), total(15, 1.5))).toEqual([{ model: 'opus', tokens: { input: 5, output: 0, cacheRead: 0, cacheWrite: 0 }, searches: 0, cost: 0.5 }])
  expect(spentSince(total(10, 1), total(10, 1))).toEqual([])
})

test('Codex reports an old request again when a conversation is opened', async () => {
  const spent: Spent[] = []
  const threads = new Map()
  const server = { threads, request: async (method: string) => (method === 'thread/resume' ? { thread: { id: 't' } } : {}), stop() {} }
  const agent = startCodex({ choice: { provider: 'chatgpt', model: 'gpt' }, start: { kind: 'resume', sessionId: 't' }, systemPrompt: '', onEvent() {} }, server as never, (item) => spent.push(item))
  agent.send({ id: 'm', text: 'Hi', images: [] }, { provider: 'chatgpt', model: 'gpt' })
  await vi.waitFor(() => expect(threads.has('t')).toBe(true))
  const report = (turnId: string, totalTokens: number) => threads.get('t').notify('thread/tokenUsage/updated', {
    turnId, tokenUsage: { total: { totalTokens }, last: { inputTokens: 100, cachedInputTokens: 60, cacheWriteInputTokens: 10, outputTokens: 5 } },
  })
  report('old', 500)
  threads.get('t').notify('turn/started', { turn: { id: 'new' } })
  report('new', 605)
  report('new', 605)
  expect(spent).toEqual([{ model: 'gpt', tokens: { input: 30, cacheRead: 60, cacheWrite: 10, output: 5 } }])
})

test('usage is added up by hour and model', async () => {
  const usage = createUsage(openDatabase(':memory:'), async () => prices)
  const tokens = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }
  vi.useFakeTimers({ now: new Date(2027, 0, 1, 12, 10) })
  usage.add('chatgpt', { model: 'haiku', tokens })
  usage.add('chatgpt', { model: 'haiku', tokens })
  vi.setSystemTime(new Date(2027, 0, 1, 13, 5))
  usage.add('chatgpt', { model: 'other', tokens })
  vi.useRealTimers()
  const entries = await usage.since(0)
  expect(entries.map(({ hour, tokens: { input }, cost }) => [new Date(hour).getHours(), input, cost?.input])).toEqual([[12, 2_000_000, 0.2], [13, 1_000_000, undefined]])
})
