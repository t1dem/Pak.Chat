import type { ModelInfo } from '@shared/types'
import { z } from 'zod'
import { chatEfforts, type OnSpent } from './agent'
import { startCodex } from './codex'
import { createCodexServer } from './codex-server'
import type { Connection } from './connection'
import type { ToolFolders } from './tool'

const modelList = z.object({
  data: z.array(z.object({
    model: z.string(),
    displayName: z.string(),
    hidden: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    defaultReasoningEffort: z.string().optional(),
    supportedReasoningEfforts: z.array(z.object({ reasoningEffort: z.string() })).optional(),
  })),
})

export function readCodexModels(answer: z.infer<typeof modelList>): ModelInfo[] {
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

const accountAnswer = z.object({
  account: z.object({ type: z.string(), email: z.string().nullish(), planType: z.string().nullish() }).nullish(),
})
const loginAnswer = z.object({ loginId: z.string(), authUrl: z.url({ protocol: /^https$/ }) })
const limitAnswer = z.object({
  usedPercent: z.number(), windowDurationMins: z.number().nullish(), resetsAt: z.number().nullish(),
}).nullish()
const usageAnswer = z.object({ rateLimits: z.object({ primary: limitAnswer, secondary: limitAnswer }) })

const limitLabel = (minutes: number | null | undefined) => {
  if (!minutes) return 'Limit'
  if (minutes === 10_080) return 'Weekly limit'
  return minutes >= 1440 ? `${Math.round(minutes / 1440)}-day limit` : `${Math.round(minutes / 60)}-hour limit`
}

export function connectCodex(folders: ToolFolders, onSpent: OnSpent): Connection {
  let signInEnd: (() => void) | undefined
  const server = createCodexServer(folders, () => signInEnd?.())

  return {
    quickModel: 'luna',
    start: (options) => startCodex(options, server, onSpent),

    // Codex keeps a conversation as long as another one continues it, so this may work only later.
    deleteSession: (id) => server.request('thread/delete', { threadId: id }, z.unknown()).then(() => true, () => false),

    async account() {
      const { account } = await server.request('account/read', {}, accountAnswer)
      if (account?.type !== 'chatgpt') return
      return { state: 'signedIn', email: account.email ?? undefined, plan: account.planType ?? undefined }
    },

    models: async () => readCodexModels(await server.request('model/list', {}, modelList)),

    async limits() {
      const { rateLimits } = await server.request('account/rateLimits/read', {}, usageAnswer)
      return [rateLimits.primary, rateLimits.secondary].flatMap((limit) => limit ? [{
        label: limitLabel(limit.windowDurationMins), usedPercent: limit.usedPercent,
        resetsAt: limit.resetsAt ? limit.resetsAt * 1000 : undefined,
      }] : [])
    },

    async signIn(signal, show) {
      const { loginId, authUrl } = await server.request('account/login/start', { type: 'chatgpt' }, loginAnswer)
      await new Promise<void>((resolve) => {
        signInEnd = resolve
        const stop = () => {
          server.request('account/login/cancel', { loginId }, z.unknown()).catch(() => {})
          resolve()
        }
        if (signal.aborted) return stop()
        signal.addEventListener('abort', stop)
        show(authUrl)
      })
      signInEnd = undefined
    },

    signOut: async () => void (await server.request('account/logout', {}, z.unknown()).catch(() => {})),
    close: server.stop,
  }
}
