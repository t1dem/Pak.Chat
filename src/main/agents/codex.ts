import { homedir } from 'node:os'
import { basename } from 'node:path'
import type { ModelChoice, ToolStep } from '@shared/types'
import { z } from 'zod'
import { kindOf, noteUnused, understand } from '../log'
import { platform } from '../platform'
import { chatToolStep, type Agent, type AgentInput, type AgentOptions, type Disk, type OnSpent } from './agent'
import type { CodexServer } from './codex-server'

// Unknown names in this list are ignored, so it also fits older and newer Codex versions.
const terminal = ['shell_tool', 'unified_exec', 'view_image']
const off = [
  'apps', 'plugins', 'hooks', 'multi_agent', 'image_generation', 'memories', 'goals',
  'browser_use', 'computer_use', 'in_app_browser', 'sleep_tool', 'tool_suggest',
]

const diskConfig = ({ files, programs, work }: Disk) => ({
  default_permissions: 'chat',
  allow_login_shell: false,
  permissions: {
    chat: {
      filesystem: { ':root': 'read', [homedir()]: 'deny', ...Object.fromEntries(platform.privateFolders.map((folder) => [folder, 'deny'])), [files]: 'read', [programs]: 'read', [work]: 'write' },
      network: { enabled: false },
    },
  },
  shell_environment_policy: { set: { TMPDIR: work } },
})

const threadAnswer = z.object({ thread: z.object({ id: z.string() }) })
const turnAnswer = z.object({ turn: z.object({ id: z.string() }) })

const webResult = z.object({ title: z.string().nullish(), url: z.string().nullish() })
const item = z.discriminatedUnion('type', [
  z.object({ type: z.literal('userMessage'), clientId: z.string().nullish() }),
  z.object({
    type: z.literal('webSearch'),
    id: z.string(),
    query: z.string().nullish(),
    action: z.object({ type: z.string(), url: z.string().nullish() }).nullish(),
    results: z.array(webResult).nullish(),
  }),
  z.object({
    type: z.literal('mcpToolCall'), id: z.string(), tool: z.string(), arguments: z.unknown().optional(), status: z.string(),
  }),
  z.object({ type: z.literal('commandExecution'), id: z.string(), command: z.string(), status: z.string() }),
  z.object({ type: z.literal('imageView'), id: z.string(), path: z.string() }),
  z.object({ type: z.literal('contextCompaction'), id: z.string() }),
])
const itemEvent = z.object({ item })
const delta = z.object({ itemId: z.string(), delta: z.string(), summaryIndex: z.number().optional() })
const turnEnd = z.object({
  turn: z.object({ id: z.string(), status: z.string(), error: z.object({ message: z.string() }).nullish() }),
})

const tokenCounts = z.object({
  inputTokens: z.number(), cachedInputTokens: z.number(), cacheWriteInputTokens: z.number().default(0), outputTokens: z.number(),
})
const spentEvent = z.object({ turnId: z.string(), tokenUsage: z.object({ last: tokenCounts.extend({ totalTokens: z.number().optional() }), total: z.object({ totalTokens: z.number() }) }) })

const content = (input: AgentInput) => [
  ...input.images.map((image) => ({ type: 'image', url: `data:${image.mediaType};base64,${image.data}` })),
  { type: 'text', text: input.text, text_elements: [] },
]

/** Codex shows the whole call of the shell around a command. */
const bare = (command: string) => /^\S*sh -l?c (['"])(.*)\1$/s.exec(command)?.[2] ?? command

/** Codex reports both searches and opened pages as a web search. */
function webStep(search: z.infer<typeof item> & { type: 'webSearch' }, state: ToolStep['state']): ToolStep {
  const results = (search.results ?? []).flatMap(({ title, url }) => (url ? [{ title: title || url, url }] : []))
  const isSearch = !search.action || search.action.type === 'search'
  const url = search.action?.url ?? results[0]?.url
  if (!isSearch && url) return { type: 'page', id: search.id, state, url }
  return { type: 'search', id: search.id, state, query: search.query ?? '', results }
}

export function startCodex(options: AgentOptions, server: CodexServer, onSpent: OnSpent): Agent {
  const { start, onEvent } = options
  let thread: string | undefined
  let turn: string | undefined
  let model = options.choice.model
  /** The turn that was started last, and how much was counted by then. */
  let counted = { turn: '', total: 0 }
  /** How many tokens the conversation takes up, and how many it did before it was last compacted. */
  let size: number | undefined
  let sizeBefore: number | undefined
  let isAnswering = false
  let isStopping = false
  let isClosed = false
  /** Messages that came before Codex had started the turn they belong to. */
  let early: AgentInput[] = []

  const fail = (error: unknown) => {
    if (!isAnswering) return
    isAnswering = false
    onEvent({ type: 'end', state: 'failed', error: error instanceof Error ? error.message : '' })
  }

  const stopTurn = () => {
    if (thread && turn) server.request('turn/interrupt', { threadId: thread, turnId: turn }, z.unknown()).catch(fail)
  }

  const steer = (input: AgentInput) => {
    // Refused when the answer has just ended. The chat then sends the message as the next turn.
    server.request('turn/steer', {
      threadId: thread, expectedTurnId: turn, clientUserMessageId: input.id, input: content(input),
    }, z.unknown()).catch(() => {})
  }

  const notify = (method: string, params: Record<string, unknown>) => {
    switch (method) {
      case 'turn/started':
        turn = understand('chatgpt', method, turnAnswer, params)?.turn.id
        counted = { ...counted, turn: turn ?? '' }
        if (isStopping) stopTurn()
        else early.forEach(steer)
        early = []
        break
      case 'item/agentMessage/delta': {
        const text = understand('chatgpt', method, delta, params)
        if (text?.delta) onEvent({ type: 'text', block: text.itemId, delta: text.delta })
        break
      }
      case 'item/reasoning/summaryTextDelta': {
        const thought = understand('chatgpt', method, delta, params)
        if (thought?.delta) {
          onEvent({ type: 'thought', block: `${thought.itemId}/${thought.summaryIndex ?? 0}`, delta: thought.delta })
        }
        break
      }
      case 'item/started':
      case 'item/completed': {
        const reported = understand('chatgpt', kindOf(params.item), itemEvent, params)?.item
        if (!reported) break
        const isDone = method === 'item/completed'
        if (reported.type === 'userMessage') {
          if (!isDone && reported.clientId) onEvent({ type: 'read', id: reported.clientId })
        } else if (reported.type === 'webSearch') {
          onEvent({ type: 'step', step: webStep(reported, isDone ? 'done' : 'running') })
        } else if (reported.type === 'contextCompaction') {
          if (!isDone) sizeBefore = size
          // The new size comes just before the end.
          const sizes = isDone && sizeBefore !== undefined && size !== sizeBefore ? { before: sizeBefore, after: size } : {}
          onEvent({ type: 'step', step: { type: 'compaction', id: reported.id, state: isDone ? 'done' : 'running', ...sizes } })
        } else if (reported.type === 'imageView') {
          onEvent({ type: 'step', step: { type: 'file', id: reported.id, state: isDone ? 'done' : 'running', name: basename(reported.path) } })
        } else {
          const state = ['failed', 'declined'].includes(reported.status) ? 'failed' : isDone ? 'done' : 'running'
          if (reported.type === 'commandExecution') onEvent({ type: 'step', step: { type: 'command', id: reported.id, state, command: bare(reported.command) } })
          else onEvent({ type: 'step', step: chatToolStep(reported.id, reported.tool, reported.arguments, state) })
        }
        break
      }
      case 'thread/tokenUsage/updated': {
        const spent = understand('chatgpt', method, spentEvent, params)
        size = spent?.tokenUsage.last.totalTokens ?? size
        // A conversation that is opened again reports its last request once more.
        if (!spent || spent.turnId !== counted.turn || spent.tokenUsage.total.totalTokens === counted.total) break
        counted.total = spent.tokenUsage.total.totalTokens
        const { inputTokens, cachedInputTokens: cacheRead, cacheWriteInputTokens: cacheWrite, outputTokens: output } = spent.tokenUsage.last
        // After a compaction only the size is new.
        if (!inputTokens && !output) break
        onSpent({ model, tokens: { input: inputTokens - cacheRead - cacheWrite, cacheRead, cacheWrite, output } })
        break
      }
      case 'turn/completed': {
        const ended = understand('chatgpt', method, turnEnd, params)?.turn
        if (!ended || !isAnswering) break
        isAnswering = false
        turn = undefined
        if (ended.status === 'failed') onEvent({ type: 'end', state: 'failed', error: ended.error?.message ?? '' })
        else onEvent({ type: 'end', state: ended.status === 'interrupted' ? 'stopped' : 'done', ref: ended.id })
        break
      }
      default: noteUnused('chatgpt', method)
    }
  }

  const open = async (choice: ModelChoice) => {
    const config: Record<string, unknown> = {
      project_doc_max_bytes: 0,
      web_search: options.toolsUrl ? 'live' : 'disabled',
      ...Object.fromEntries(off.map((name) => [`features.${name}`, false])),
      ...Object.fromEntries(terminal.map((name) => [`features.${name}`, options.disk !== undefined])),
      ...(options.disk && diskConfig(options.disk)),
    }
    if (options.toolsUrl) config.mcp_servers = { chat: { url: options.toolsUrl, default_tools_approval_mode: 'approve' } }
    const common = {
      model: choice.model, approvalPolicy: 'never', baseInstructions: options.systemPrompt, config,
      // The two exclude each other.
      ...(options.disk ? { cwd: options.disk.work } : { sandbox: 'read-only' }),
    }
    const isKept = options.toolsUrl !== undefined
    switch (start.kind) {
      case 'fresh': return server.request('thread/start', { ...common, ephemeral: !isKept }, threadAnswer)
      case 'resume':
        return server.request('thread/resume', { ...common, threadId: start.sessionId, excludeTurns: true }, threadAnswer)
      case 'fork':
        return server.request('thread/fork', {
          ...common, threadId: start.sessionId, lastTurnId: start.ref, excludeTurns: true, ephemeral: false,
        }, threadAnswer)
    }
  }

  const release = (id: string) => {
    server.threads.delete(id)
    server.request('thread/unsubscribe', { threadId: id }, z.unknown()).catch(() => {})
  }

  const send = async (input: AgentInput, choice: ModelChoice) => {
    isAnswering = true
    isStopping = false
    model = choice.model
    turn = undefined
    early = []
    try {
      if (!thread) {
        const opened = await open(choice).catch((error: unknown) => {
          // A missing conversation is the only thing that can be fixed by starting over.
          if (start.kind === 'fresh' || !(error instanceof Error) || !/not found|no rollout|unknown|invalid/i.test(error.message)) throw error
        })
        if (!opened) {
          isAnswering = false
          return onEvent({ type: 'lost' })
        }
        const id = opened.thread.id
        if (isClosed) return release(id)
        thread = id
        server.threads.set(id, {
          notify,
          exit(error) {
            isAnswering = false
            onEvent({ type: 'exit', error })
          },
        })
        onEvent({ type: 'session', id })
      }
      if (isStopping) {
        isAnswering = false
        return onEvent({ type: 'end', state: 'stopped' })
      }
      await server.request('turn/start', {
        threadId: thread, input: content(input), model: choice.model, effort: choice.effort, summary: 'detailed',
      }, z.unknown())
    } catch (error) {
      fail(error)
    }
  }

  return {
    send: (input, choice) => void send(input, choice),
    steer: (input) => (turn ? steer(input) : void early.push(input)),
    interrupt() {
      isStopping = true
      stopTurn()
    },
    close() {
      isClosed = true
      if (isAnswering) stopTurn()
      if (thread) release(thread)
    },
    accepts: () => true,
    readsLeftovers: false,
  }
}
