import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { basename, join } from 'node:path'
import type { Compaction, ToolStep } from '@shared/types'
import { z } from 'zod'
import { kindOf, log, understand } from '../log'
import { platform } from '../platform'
import { chatToolStep, type Agent, type AgentInput, type AgentOptions, type Disk, type OnSpent } from './agent'
import { parseLine, Tool, type ToolFolders } from './tool'

/** No coding tools, project files, user settings or outside servers. */
export const claudeBase = [
  '-p', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json', '--setting-sources', '',
  '--strict-mcp-config', '--no-chrome',
]

const webTools = 'WebSearch,WebFetch'

/** Only a short path works: with a longer one, such as in the profile, commands get the folder of all Claude Code sessions. */
const temporary = `/tmp/pak-chat-${userInfo().uid}`

/** The sandbox holds commands, and the permissions hold the tool that reads files. */
const diskSettings = ({ files, programs, work }: Disk, start: string) => ({
  sandbox: {
    enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false,
    filesystem: { denyRead: ['~/', ...platform.privateFolders], allowRead: [files, programs, work, `/private${temporary}`, temporary], allowWrite: [work], denyWrite: [files, programs, start] },
    network: { allowedDomains: [], strictAllowlist: true },
  },
  permissions: { blockReadsOutsideWorkingDirectories: true },
})

const contentBlock = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tool_use'), id: z.string(), name: z.string(), input: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal('tool_result'), tool_use_id: z.string(), is_error: z.boolean().nullish() }),
])

/** What a conversation has taken since it began, by model. */
const totalsSchema = z.record(z.string(), z.object({
  inputTokens: z.number(), outputTokens: z.number(), cacheReadInputTokens: z.number(), cacheCreationInputTokens: z.number(),
  webSearchRequests: z.number().default(0), costUSD: z.number(),
}))
type Totals = z.infer<typeof totalsSchema>

/** A conversation that goes on counts from where it was, and so does a copy of it. Claude Code writes that into its file. */
async function readTotals(folder: string, sessionId: string): Promise<Totals> {
  const projects = join(folder, 'projects')
  for (const project of await readdir(projects).catch(() => [])) {
    const text = await readFile(join(projects, project, `${sessionId}.jsonl`), 'utf8').catch(() => '')
    const line = text.split('\n').findLast((item) => item.includes('"type":"cost-state"'))
    const totals = line && z.object({ modelUsage: totalsSchema }).safeParse(parseLine(line)).data
    if (totals) return totals.modelUsage
  }
  return {}
}

export const spentSince = (before: Totals, now: Totals) => Object.entries(now).flatMap(([model, total]) => {
  const last = before[model]
  const tokens = {
    input: total.inputTokens - (last?.inputTokens ?? 0), output: total.outputTokens - (last?.outputTokens ?? 0),
    cacheRead: total.cacheReadInputTokens - (last?.cacheReadInputTokens ?? 0), cacheWrite: total.cacheCreationInputTokens - (last?.cacheCreationInputTokens ?? 0),
  }
  if (Object.values(tokens).some((count) => count < 0) || !Object.values(tokens).some(Boolean)) return []
  return [{ model: model.replace(/\[.*\]$/, ''), tokens, searches: total.webSearchRequests - (last?.webSearchRequests ?? 0), cost: total.costUSD - (last?.costUSD ?? 0) }]
})

const event = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('system'), subtype: z.string(), session_id: z.string().optional(), uuid: z.string().optional(),
    // Other reports have a status of their own kind.
    status: z.unknown().optional(), compact_result: z.string().optional(), compact_error: z.string().optional(), compact_metadata: z.unknown().optional(),
  }),
  z.object({
    type: z.literal('stream_event'),
    parent_tool_use_id: z.string().nullish(),
    event: z.object({
      type: z.string(),
      delta: z.object({ text: z.string().optional(), thinking: z.string().optional() }).optional(),
    }),
  }),
  z.object({ type: z.literal('assistant'), uuid: z.string(), message: z.object({ content: z.array(z.unknown()) }) }),
  z.object({
    type: z.literal('user'),
    uuid: z.string().optional(),
    isReplay: z.boolean().optional(),
    message: z.object({ content: z.union([z.string(), z.array(z.unknown())]) }),
    tool_use_result: z.unknown().optional(),
  }),
  z.object({
    type: z.literal('result'),
    subtype: z.string(),
    is_error: z.boolean(),
    result: z.string().optional(),
    errors: z.array(z.string()).optional(),
    modelUsage: z.unknown().optional(),
  }),
  z.object({
    type: z.literal('control_request'),
    request_id: z.string(),
    request: z.object({ subtype: z.literal('can_use_tool'), tool_name: z.string(), input: z.record(z.string(), z.unknown()) }),
  }),
])

/**
 * Claude Code asks about commands whose paths it can't read from their text, even paths in the folders of the chat.
 * The sandbox holds these commands anyway, so they may run. Nothing else gets more than the settings give it.
 */
const permit = (name: string, input: Record<string, unknown>) =>
  name === 'Bash' && !input.dangerouslyDisableSandbox
    ? { behavior: 'allow', updatedInput: input }
    : { behavior: 'deny', message: 'This is outside of what the chat may reach.' }

const compactionSizes = z.object({ pre_tokens: z.number(), post_tokens: z.number().optional() })
const searchResult = z.object({
  results: z.array(z.union([
    z.string(),
    z.object({ content: z.array(z.object({ title: z.string(), url: z.string() })) }),
  ])),
})
const fetchResult = z.object({ code: z.number() })

const content = (input: AgentInput) => [
  ...input.images.map((image) => ({
    type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data },
  })),
  { type: 'text', text: input.text },
]

export function startClaude(options: AgentOptions, folders: ToolFolders, onSpent: OnSpent): Agent {
  const { choice, start, disk, onEvent } = options
  const args = [
    ...claudeBase, '--include-partial-messages', '--replay-user-messages', '--thinking-display', 'summarized',
    '--model', choice.model, '--system-prompt', options.systemPrompt,
  ]
  if (choice.effort) args.push('--effort', choice.effort)
  if (options.toolsUrl) {
    const servers = { mcpServers: { chat: { type: 'http', url: options.toolsUrl } } }
    args.push(
      '--mcp-config', JSON.stringify(servers), '--tools', disk ? `${webTools},Bash,Read` : webTools,
      '--allowedTools', `${webTools}${disk ? ',Bash,Read' : ''},mcp__chat__read_messages,mcp__chat__find_chats,mcp__chat__open_file,mcp__chat__find_photos`,
    )
    if (disk) args.push('--permission-prompt-tool', 'stdio', '--settings', JSON.stringify(diskSettings(disk, folders.work)), '--add-dir', disk.files, '--add-dir', disk.work)
  } else {
    args.push('--tools', '', '--no-session-persistence')
  }
  if (start.kind !== 'fresh') args.push('--resume', start.sessionId)
  if (start.kind === 'fork') args.push('--resume-session-at', start.ref, '--fork-session')

  let block = 0
  let ref: string | undefined
  let hasBegun = false
  let isStopping = false
  let totals = start.kind === 'fresh' ? Promise.resolve<Totals>({}) : readTotals(folders.claude, start.sessionId)
  const steps = new Map<string, ToolStep>()
  let compaction: Compaction | undefined

  const update = (step: ToolStep) => {
    steps.set(step.id, step)
    onEvent({ type: 'step', step })
  }

  const compact = (step: Compaction) => {
    compaction = step
    onEvent({ type: 'step', step })
  }

  const begin = (id: string, name: string, input: Record<string, unknown>) => {
    if (name === 'WebSearch') {
      update({ type: 'search', id, state: 'running', query: String(input.query ?? ''), results: [] })
    } else if (name === 'WebFetch') {
      update({ type: 'page', id, state: 'running', url: String(input.url ?? '') })
    } else if (name === 'Bash') {
      update({ type: 'command', id, state: 'running', command: String(input.command ?? ''), title: input.description ? String(input.description) : undefined })
    } else if (name === 'Read') {
      update({ type: 'file', id, state: 'running', name: basename(String(input.file_path ?? '')) })
    } else if (name.startsWith('mcp__chat__')) {
      update(chatToolStep(id, name.slice('mcp__chat__'.length), input, 'running'))
    }
  }

  const finish = (id: string, isError: boolean, result: unknown) => {
    const step = steps.get(id)
    if (!step) return
    const state = isError ? 'failed' : 'done'
    if (step.type === 'search') {
      const found = searchResult.safeParse(result).data?.results ?? []
      update({ ...step, state, results: found.flatMap((item) => (typeof item === 'string' ? [] : item.content)) })
    } else if (step.type === 'page') {
      const code = fetchResult.safeParse(result).data?.code ?? 200
      update({ ...step, state: code >= 400 ? 'failed' : state })
    } else {
      update({ ...step, state })
    }
  }

  const tool = new Tool('claude', args, folders, {
    line(line) {
      const sent = parseLine(line)
      // A plain notice
      if (sent === undefined) return
      const message = understand('claude', kindOf(sent), event, sent)
      if (!message) return
      switch (message.type) {
        case 'system':
          if (message.subtype === 'init' && message.session_id && !hasBegun) {
            hasBegun = true
            onEvent({ type: 'session', id: message.session_id })
          } else if (message.subtype === 'status' && message.status === 'compacting') {
            compact({ type: 'compaction', id: message.uuid ?? randomUUID(), state: 'running' })
          } else if (message.subtype === 'status' && message.compact_result && compaction) {
            const isDone = message.compact_result === 'success'
            if (!isDone && !isStopping) log(`Claude Code couldn’t make room in a conversation: ${message.compact_error ?? 'no reason'}`)
            compact({ ...compaction, state: isDone ? 'done' : 'failed' })
          } else if (message.subtype === 'compact_boundary') {
            const sizes = understand('claude', 'compact_boundary', compactionSizes, message.compact_metadata)
            compact({ type: 'compaction', id: compaction?.id ?? message.uuid ?? randomUUID(), state: 'done', before: sizes?.pre_tokens, after: sizes?.post_tokens })
            compaction = undefined
          }
          break
        case 'stream_event': {
          if (message.parent_tool_use_id) break
          if (message.event.type === 'content_block_start') block++
          const { text, thinking } = message.event.delta ?? {}
          if (text) onEvent({ type: 'text', block: String(block), delta: text })
          if (thinking) onEvent({ type: 'thought', block: String(block), delta: thinking })
          break
        }
        case 'assistant':
          ref = message.uuid
          for (const item of message.message.content) {
            const use = understand('claude', kindOf(item), contentBlock, item)
            if (use?.type === 'tool_use') begin(use.id, use.name, use.input)
          }
          break
        case 'user':
          if (message.isReplay) {
            if (message.uuid) onEvent({ type: 'read', id: message.uuid, ref })
          } else if (typeof message.message.content !== 'string') {
            for (const item of message.message.content) {
              const result = understand('claude', kindOf(item), contentBlock, item)
              if (result?.type === 'tool_result') finish(result.tool_use_id, result.is_error ?? false, message.tool_use_result)
            }
          }
          break
        case 'control_request': {
          const { tool_name, input } = message.request
          tool.write({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: permit(tool_name, input) } })
          break
        }
        case 'result': {
          const wasStopping = isStopping
          isStopping = false
          steps.clear()
          compaction = undefined
          const modelUsage = message.modelUsage === undefined ? undefined : understand('claude', 'modelUsage', totalsSchema, message.modelUsage)
          if (modelUsage) {
            totals = totals.then((before) => {
              spentSince(before, modelUsage).forEach(onSpent)
              return modelUsage
            })
          }
          if (wasStopping) onEvent({ type: 'end', state: 'stopped' })
          else if (message.is_error) {
            onEvent({ type: 'end', state: 'failed', error: message.result || message.errors?.join('\n') || '' })
          } else onEvent({ type: 'end', state: 'done', ref })
          ref = undefined
        }
      }
    },
    end(error) {
      if (!hasBegun && start.kind !== 'fresh') onEvent({ type: 'lost' })
      else onEvent({ type: 'exit', error })
    },
  }, {
    // Nothing would wait for a command that goes on after the answer.
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    ...(disk && { CLAUDE_CODE_TMPDIR: temporary }),
  })

  const write = (input: AgentInput) =>
    tool.write({ type: 'user', uuid: input.id, message: { role: 'user', content: content(input) } })

  return {
    send: write,
    steer: write,
    interrupt() {
      isStopping = true
      tool.write({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } })
    },
    close: () => tool.stop(),
    accepts: (next) => next.model === choice.model && next.effort === choice.effort,
    readsLeftovers: true,
  }
}

const control = z.object({
  type: z.literal('control_response'),
  response: z.object({ response: z.unknown().optional() }),
})

/** Asks the program itself something, without starting a conversation. */
export const askClaude = (folders: ToolFolders, subtype: 'initialize' | 'get_usage') =>
  new Promise<unknown>((resolve) => {
    const tool = new Tool('claude', [...claudeBase, '--tools', '', '--no-session-persistence'], folders, {
      line(line) {
        const answer = control.safeParse(parseLine(line)).data
        if (!answer) return
        resolve(answer.response.response)
        tool.stop()
      },
      end: () => resolve(undefined),
    })
    tool.write({ type: 'control_request', request_id: '1', request: { subtype } })
  })
