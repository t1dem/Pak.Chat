import { beforeEach, expect, test, vi } from 'vitest'
import type { CodexServer } from '../src/main/agents/codex-server'

const claudeStatus = vi.hoisted(() => ({ loggedIn: true, authMethod: '', subscriptionType: null as string | null }))
const askClaude = vi.hoisted(() => vi.fn(async (_: unknown, request: string) =>
  (request === 'get_usage' ? { rate_limits: { five_hour: { utilization: 20 } } } : { models: [] })))
vi.mock('../src/main/agents/tool', () => ({ isInstalled: () => true, runTool: async () => JSON.stringify(claudeStatus), parseLine: JSON.parse }))
vi.mock('../src/main/agents/claude', () => ({ askClaude }))
/** What Codex answers. An error stands for a request that fails. */
const answers: Record<string, unknown> = {}
vi.mock('../src/main/agents/codex-server', () => ({
  createCodexServer: (): CodexServer => ({
    threads: new Map(),
    request: async (method, _params, schema) => {
      const answer = answers[method]
      if (answer instanceof Error) throw answer
      return schema.parse(answer)
    },
    stop() {},
  }),
}))

const { createAccounts } = await import('../src/main/accounts')
const { connectClaude } = await import('../src/main/agents/claude-connection')
const { connectCodex } = await import('../src/main/agents/codex-connection')


const limits = [{ label: 'Weekly limit', usedPercent: 10, resetsAt: 5000 }]
const saved = new Map<string, unknown>()

const folders = { work: '', claude: '', codex: '', programs: '', own: () => undefined }
const start = () => createAccounts({
  folders,
  connections: { claude: connectClaude(folders, () => {}), chatgpt: connectCodex(folders, () => {}) },
  store: {
    value: (key: string) => saved.get(key),
    setValue: (key: string, value: unknown) => (value === undefined ? saved.delete(key) : saved.set(key, value)),
  } as never,
  openPage() {}, onChange() {}, beforeSignOut() {},
})

beforeEach(() => {
  saved.clear()
  answers['account/read'] = { account: { type: 'chatgpt' } }
  answers['model/list'] = { data: [] }
  answers['account/rateLimits/read'] = { rateLimits: { primary: { usedPercent: 10, windowDurationMins: 10_080, resetsAt: 5 } } }
})

test('the last limits are there at once after a restart, even if a request failed before it', async () => {
  const accounts = start()
  await accounts.refresh('chatgpt')
  await vi.waitFor(() => expect(accounts.all.chatgpt.limits).toEqual(limits))

  answers['account/rateLimits/read'] = new Error('cut off')
  await accounts.refreshLimits('chatgpt')
  expect(accounts.all.chatgpt.limits).toEqual([])
  expect(start().all.chatgpt.limits).toEqual(limits)
})

test('the limits go with the account', async () => {
  const accounts = start()
  await accounts.refresh('chatgpt')
  await vi.waitFor(() => expect(accounts.all.chatgpt.limits).toEqual(limits))

  answers['account/logout'] = {}
  answers['account/read'] = { account: null }
  await accounts.signOut('chatgpt')
  expect(accounts.all.chatgpt.limits).toBeUndefined()
  expect(start().all.chatgpt.limits).toBeUndefined()
})

test('an account that pays for what it uses is signed in and is not asked for limits', async () => {
  const accounts = start()
  Object.assign(claudeStatus, { authMethod: 'api_key' })
  await accounts.refresh('claude')
  await accounts.refreshLimits('claude')
  expect(accounts.all.claude.status).toMatchObject({ state: 'signedIn', isMetered: true })
  expect(askClaude).not.toHaveBeenCalledWith(expect.anything(), 'get_usage')

  Object.assign(claudeStatus, { authMethod: 'claude.ai', subscriptionType: 'max' })
  await accounts.refresh('claude')
  expect(accounts.all.claude.status).toMatchObject({ plan: 'max', isMetered: false })
  await vi.waitFor(() => expect(accounts.all.claude.limits).toMatchObject([{ usedPercent: 20 }]))
})
