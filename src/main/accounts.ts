import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  modelSchema, toolNames, type Account, type Accounts, type ClaudeSignIn, type ModelChoice, type ModelInfo, type Provider, type UsageLimit, usageLimitSchema,
} from '@shared/types'
import { z } from 'zod'
import { askClaude } from './agents/claude'
import type { CodexServer } from './agents/codex-server'
import { isInstalled, parseLine, runTool, Tool, type ToolFolders } from './agents/tool'
import type { Store } from './chat/store'
import { platform } from './platform'

/** Levels a chat can use. The others start agents or keep working in the background. */
const chatEfforts = ['low', 'medium', 'high', 'xhigh', 'max']

const claudeModels = z.object({
  models: z.array(z.object({
    value: z.string(),
    displayName: z.string(),
    resolvedModel: z.string().optional(),
    supportedEffortLevels: z.array(z.string()).optional(),
    overflow: z.boolean().optional(),
  })),
})

const codexModels = z.object({
  data: z.array(z.object({
    model: z.string(),
    displayName: z.string(),
    hidden: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    defaultReasoningEffort: z.string().optional(),
    supportedReasoningEfforts: z.array(z.object({ reasoningEffort: z.string() })).optional(),
  })),
})

/** With API billing, Claude Code calls a model just Opus. Its full id, such as claude-opus-5-6, still has the version. */
function claudeName(name: string, id = '') {
  const [, major, minor] = /^claude-[a-z]+-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(id) ?? []
  return /\d/.test(name) || !major ? name : `${name} ${minor ? `${major}.${minor}` : major}`
}

export function readClaudeModels(answer: unknown): ModelInfo[] {
  const list = claudeModels.safeParse(answer).data?.models ?? []
  const defaultModel = list.find((model) => model.value === 'default')?.resolvedModel
  return list.filter((model) => model.value !== 'default').map((model) => {
    const efforts = chatEfforts.filter((effort) => model.supportedEffortLevels?.includes(effort))
    return {
      provider: 'claude', id: model.value, name: claudeName(model.displayName, model.resolvedModel), efforts,
      defaultEffort: efforts.includes('medium') ? 'medium' : efforts[0],
      isDefault: defaultModel !== undefined && model.resolvedModel === defaultModel,
      isOlder: model.overflow ?? false,
    }
  })
}

export function readCodexModels(answer: z.infer<typeof codexModels>): ModelInfo[] {
  // Codex lists the newest first and doesn't mark the older ones of a family, such as Sol.
  const families = new Set<string>()
  return answer.data.filter((model) => !model.hidden).map((model) => {
    const efforts = chatEfforts.filter((effort) => model.supportedReasoningEfforts?.some((item) => item.reasoningEffort === effort))
    const words = model.displayName.split(/[- ]+/)
    const family = words.at(-1) ?? ''
    const isOlder = families.has(family)
    families.add(family)
    return {
      provider: 'chatgpt', id: model.model, name: words.join(' ').replace('GPT ', 'GPT-'), efforts,
      defaultEffort: efforts.find((effort) => effort === model.defaultReasoningEffort) ?? efforts[0],
      isDefault: model.isDefault ?? false, isOlder,
    }
  })
}

const claudeStatus = z.object({
  loggedIn: z.boolean(), authMethod: z.string().nullish(), email: z.string().nullish(), subscriptionType: z.string().nullish(),
})
const codexAccount = z.object({
  account: z.object({ type: z.string(), email: z.string().nullish(), planType: z.string().nullish() }).nullish(),
})
const codexLogin = z.object({ loginId: z.string(), authUrl: z.url({ protocol: /^https$/ }) })

const claudeLimit = z.object({ utilization: z.number().nullish(), resets_at: z.string().nullish() }).nullish()
const claudeUsage = z.object({ rate_limits: z.object({ five_hour: claudeLimit, seven_day: claudeLimit }).nullish() })
const codexLimit = z.object({
  usedPercent: z.number(), windowDurationMins: z.number().nullish(), resetsAt: z.number().nullish(),
}).nullish()
const codexUsage = z.object({ rateLimits: z.object({ primary: codexLimit, secondary: codexLimit }) })

const limitLabel = (minutes: number | null | undefined) => {
  if (!minutes) return 'Limit'
  if (minutes === 10_080) return 'Weekly limit'
  return minutes >= 1440 ? `${Math.round(minutes / 1440)}-day limit` : `${Math.round(minutes / 60)}-hour limit`
}

/** The address comes from another program, so only Claude's own pages are opened. */
export function claudePage(text: string) {
  const url = URL.parse(text.trim())
  if (!url || url.protocol !== 'https:' || url.username) return
  const isOwn = ['claude.ai', 'claude.com', 'anthropic.com'].some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  return isOwn ? url.href : undefined
}

type Options = {
  folders: ToolFolders
  codex: CodexServer
  store: Store
  openPage: (url: string) => void
  onChange: (accounts: Accounts) => void
  beforeSignOut: (provider: Provider) => void
}

/**
 * Sign-in and the model list of each provider. The provider's own program runs the sign-in and
 * keeps its result. This app only opens the page it asks for.
 */
export function createAccounts({ folders, codex, store, openPage, onChange, beforeSignOut }: Options) {
  const savedModels = store.value('models', z.array(modelSchema)) ?? []
  const initial = (provider: Provider): Account => ({
    status: { state: 'checking' }, models: savedModels.filter((model) => model.provider === provider),
    limits: store.value(`limits.${provider}`, z.array(usageLimitSchema)),
  })
  let accounts: Accounts = { claude: initial('claude'), chatgpt: initial('chatgpt') }
  let signInEnd: (() => void) | undefined
  const cancel: Partial<Record<Provider, () => void>> = {}

  const update = (provider: Provider, change: Partial<Account>) => {
    // The next account has limits of its own.
    if (change.status?.state === 'signedOut') change = { ...change, limits: undefined }
    accounts = { ...accounts, [provider]: { ...accounts[provider], ...change } }
    if (change.models) store.setValue('models', [...accounts.claude.models, ...accounts.chatgpt.models])
    // A request that failed, such as one cut off when the app quits, leaves the saved ones alone.
    if ('limits' in change && change.limits?.length !== 0) store.setValue(`limits.${provider}`, change.limits)
    onChange(accounts)
  }

  const readLimits: Record<Provider, () => Promise<UsageLimit[]>> = {
    async claude() {
      const limits = claudeUsage.safeParse(await askClaude(folders, 'get_usage')).data?.rate_limits
      return [['5-hour limit', limits?.five_hour] as const, ['Weekly limit', limits?.seven_day] as const].flatMap(([label, limit]) =>
        limit?.utilization == null ? [] : [{
          label, usedPercent: limit.utilization, resetsAt: limit.resets_at ? Date.parse(limit.resets_at) : undefined,
        }])
    },
    async chatgpt() {
      const { rateLimits } = await codex.request('account/rateLimits/read', {}, codexUsage)
      return [rateLimits.primary, rateLimits.secondary].flatMap((limit) => limit ? [{
        label: limitLabel(limit.windowDurationMins), usedPercent: limit.usedPercent,
        resetsAt: limit.resetsAt ? limit.resetsAt * 1000 : undefined,
      }] : [])
    },
  }

  /** How much of the subscription is used up. The answer takes a while, so the last one is kept and shown until then. */
  const refreshLimits = async (provider: Provider) => {
    const { status } = accounts[provider]
    if (status.state !== 'signedIn' || status.isMetered) return
    const limits = await readLimits[provider]().catch(() => [])
    if (accounts[provider].status.state === 'signedIn') update(provider, { limits })
  }

  const check: Record<Provider, () => Promise<void>> = {
    async claude() {
      const status = claudeStatus.parse(parseLine(await runTool('claude', ['auth', 'status', '--json'], folders)))
      if (!status.loggedIn) return update('claude', { status: { state: 'signedOut' } })
      const isMetered = status.authMethod !== 'claude.ai'
      update('claude', {
        status: { state: 'signedIn', email: status.email ?? undefined, plan: isMetered ? undefined : status.subscriptionType ?? undefined, isMetered },
        error: undefined,
      })
      void refreshLimits('claude')
      const models = readClaudeModels(await askClaude(folders, 'initialize'))
      if (models.length) update('claude', { models })
    },
    async chatgpt() {
      const { account } = await codex.request('account/read', {}, codexAccount)
      if (account?.type !== 'chatgpt') return update('chatgpt', { status: { state: 'signedOut' } })
      update('chatgpt', {
        status: { state: 'signedIn', email: account.email ?? undefined, plan: account.planType ?? undefined }, error: undefined,
      })
      void refreshLimits('chatgpt')
      const models = readCodexModels(await codex.request('model/list', {}, codexModels))
      if (models.length) update('chatgpt', { models })
    },
  }

  const refresh = async (provider: Provider) => {
    // It ends with a check of its own.
    if (accounts[provider].status.state === 'signingIn') return
    if (!isInstalled(provider, folders)) return update(provider, { status: { state: 'notInstalled' }, error: undefined })
    if (accounts[provider].status.state !== 'signedIn') update(provider, { status: { state: 'checking' }, error: undefined })
    try {
      await check[provider]()
    } catch {
      // The account is known at this point if only the model list failed.
      if (accounts[provider].status.state === 'signedIn') return
      update(provider, { status: { state: 'notInstalled' }, error: `${toolNames[provider]} doesn’t start.` })
    }
  }

  const show = (provider: Provider, page: string) => {
    update(provider, { status: { state: 'signingIn', page } })
    openPage(page)
  }

  const signInWith: Record<Provider, (signal: AbortSignal, method: ClaudeSignIn) => Promise<void>> = {
    /**
     * `claude auth login` opens the page itself, but only once. A stand-in browser records the
     * address instead, so the app can open it again if the user closes the tab.
     */
    async claude(signal, method) {
      const folder = await mkdtemp(join(tmpdir(), 'pak-chat-'))
      try {
        const browser = await platform.standInBrowser(folder)
        await new Promise<void>((resolve) => {
          const tool = new Tool('claude', ['auth', 'login', `--${method}`], folders, {
            line: () => {},
            end() {
              clearInterval(waiting)
              resolve()
            },
          }, { BROWSER: browser.program })
          signal.addEventListener('abort', () => tool.stop())
          if (signal.aborted) tool.stop()
          const waiting = setInterval(async () => {
            const page = claudePage(await readFile(browser.address, 'utf8').catch(() => ''))
            if (!page || signal.aborted) return
            clearInterval(waiting)
            show('claude', page)
          }, 150)
        })
      } finally {
        await rm(folder, { recursive: true, force: true })
      }
    },
    async chatgpt(signal) {
      const { loginId, authUrl } = await codex.request('account/login/start', { type: 'chatgpt' }, codexLogin)
      await new Promise<void>((resolve) => {
        signInEnd = resolve
        const stop = () => {
          codex.request('account/login/cancel', { loginId }, z.unknown()).catch(() => {})
          resolve()
        }
        if (signal.aborted) return stop()
        signal.addEventListener('abort', stop)
        show('chatgpt', authUrl)
      })
      signInEnd = undefined
    },
  }

  return {
    get all() {
      return accounts
    },
    refresh,
    refreshLimits,
    onSignInEnd: () => signInEnd?.(),

    /** Only Claude has more than one way in. */
    async signIn(provider: Provider, method: ClaudeSignIn = 'claudeai') {
      if (accounts[provider].status.state === 'signingIn') return
      const controller = new AbortController()
      cancel[provider] = () => controller.abort()
      update(provider, { status: { state: 'signingIn' }, error: undefined })
      try {
        await signInWith[provider](controller.signal, method)
      } catch {}
      update(provider, { status: { state: 'checking' } })
      await refresh(provider)
      if (accounts[provider].status.state === 'signedOut' && !controller.signal.aborted) {
        update(provider, { error: 'Sign-in failed. Try again.' })
      }
    },
    cancelSignIn: (provider: Provider) => cancel[provider]?.(),
    openSignInPage(provider: Provider) {
      const { status } = accounts[provider]
      if (status.state === 'signingIn' && status.page) openPage(status.page)
    },
    async signOut(provider: Provider) {
      beforeSignOut(provider)
      update(provider, { status: { state: 'checking' } })
      if (provider === 'claude') await runTool('claude', ['auth', 'logout'], folders)
      else await codex.request('account/logout', {}, z.unknown()).catch(() => {})
      await refresh(provider)
    },

    async version(provider: Provider) {
      if (isInstalled(provider, folders)) return (await runTool(provider, ['--version'], folders)).match(/\d+\.\d+\S*/)?.[0]
    },

    /** The provider's fastest model, for work the user doesn't see. */
    quickChoice(choice: ModelChoice): ModelChoice {
      const family = choice.provider === 'claude' ? 'haiku' : 'luna'
      const quick = accounts[choice.provider].models.find((model) => !model.isOlder && model.id.includes(family))
      return quick ? { provider: quick.provider, model: quick.id, effort: quick.efforts[0] } : choice
    },
  }
}
