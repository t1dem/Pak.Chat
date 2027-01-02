import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelInfo } from '@shared/types'
import { z } from 'zod'
import { understand } from '../log'
import { platform } from '../platform'
import { chatEfforts, type OnSpent } from './agent'
import { askClaude, startClaude } from './claude'
import type { Connection } from './connection'
import { parseLine, runTool, Tool, type ToolFolders } from './tool'

const modelList = z.object({
  models: z.array(z.object({
    value: z.string(),
    displayName: z.string(),
    resolvedModel: z.string().optional(),
    supportedEffortLevels: z.array(z.string()).optional(),
    overflow: z.boolean().optional(),
  })),
})

/** With API billing, Claude Code calls a model just Opus. Its full id, such as claude-opus-5-6, still has the version. */
function fullName(name: string, id = '') {
  const [, major, minor] = /^claude-[a-z]+-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(id) ?? []
  return /\d/.test(name) || !major ? name : `${name} ${minor ? `${major}.${minor}` : major}`
}

export function readClaudeModels(answer: unknown): ModelInfo[] {
  const list = understand('claude', 'initialize', modelList, answer)?.models ?? []
  const defaultModel = list.find((model) => model.value === 'default')?.resolvedModel
  return list.filter((model) => model.value !== 'default').map((model) => {
    const efforts = chatEfforts.filter((effort) => model.supportedEffortLevels?.includes(effort))
    return {
      provider: 'claude', id: model.value, name: fullName(model.displayName, model.resolvedModel), efforts,
      defaultEffort: efforts.includes('medium') ? 'medium' : efforts[0],
      isDefault: defaultModel !== undefined && model.resolvedModel === defaultModel,
      isOlder: model.overflow ?? false,
    }
  })
}

const statusAnswer = z.object({
  loggedIn: z.boolean(), authMethod: z.string().nullish(), email: z.string().nullish(), subscriptionType: z.string().nullish(),
})
const limitAnswer = z.object({ utilization: z.number().nullish(), resets_at: z.string().nullish() }).nullish()
const usageAnswer = z.object({ rate_limits: z.object({ five_hour: limitAnswer, seven_day: limitAnswer }).nullish() })

/** The address comes from another program, so only Claude's own pages are opened. */
export function claudePage(text: string) {
  const url = URL.parse(text.trim())
  if (!url || url.protocol !== 'https:' || url.username) return
  const isOwn = ['claude.ai', 'claude.com', 'anthropic.com'].some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  return isOwn ? url.href : undefined
}

export const connectClaude = (folders: ToolFolders, onSpent: OnSpent): Connection => ({
  quickModel: 'haiku',
  start: (options) => startClaude(options, folders, onSpent),

  async deleteSession(id) {
    const projects = join(folders.claude, 'projects')
    for (const project of await readdir(projects).catch(() => [])) {
      await rm(join(projects, project, `${id}.jsonl`), { force: true })
      await rm(join(projects, project, id), { recursive: true, force: true })
    }
    return true
  },

  async account() {
    const status = statusAnswer.parse(parseLine(await runTool('claude', ['auth', 'status', '--json'], folders)))
    if (!status.loggedIn) return
    const isMetered = status.authMethod !== 'claude.ai'
    return { state: 'signedIn', email: status.email ?? undefined, plan: isMetered ? undefined : status.subscriptionType ?? undefined, isMetered }
  },

  models: async () => readClaudeModels(await askClaude(folders, 'initialize')),

  async limits() {
    const limits = understand('claude', 'get_usage', usageAnswer, await askClaude(folders, 'get_usage'))?.rate_limits
    return [['5-hour limit', limits?.five_hour] as const, ['Weekly limit', limits?.seven_day] as const].flatMap(([label, limit]) =>
      limit?.utilization == null ? [] : [{
        label, usedPercent: limit.utilization, resetsAt: limit.resets_at ? Date.parse(limit.resets_at) : undefined,
      }])
  },

  /**
   * `claude auth login` opens the page itself, but only once. A stand-in browser records the
   * address instead, so the app can open it again if the user closes the tab.
   */
  async signIn(signal, show, method = 'claudeai') {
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
          show(page)
        }, 150)
      })
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  },

  signOut: async () => void (await runTool('claude', ['auth', 'logout'], folders)),

  /** Each chat has a program of its own, which ends with the chat. */
  close() {},
})
