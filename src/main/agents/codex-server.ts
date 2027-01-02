import { z } from 'zod'
import { understand } from '../log'
import { parseLine, Tool, type ToolFolders } from './tool'

const message = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
  result: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional(),
})

export type ThreadHandler = {
  notify: (method: string, params: Record<string, unknown>) => void
  exit: (error: string) => void
}

/** An unused server gives its memory back after this time. Starting it again takes a tenth of a second. */
const idleTime = 60_000
// Codex would otherwise download its plugin catalog, over 100 MB, which a chat has no use for.
const args = ['app-server', '-c', 'features.plugins=false', '-c', 'features.apps=false']

type Connection = {
  tool: Tool
  pending: Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>
  ready: Promise<unknown>
}

/** One `codex app-server` process that serves every ChatGPT chat of a profile, its sign-in and its models. */
export function createCodexServer(folders: ToolFolders, onSignInEnd: () => void) {
  const threads = new Map<string, ThreadHandler>()
  let connection: Connection | undefined
  let lastId = 0
  let isSigningIn = false
  let idle: NodeJS.Timeout | undefined

  const stop = () => {
    clearTimeout(idle)
    connection?.tool.stop()
    // The next request must not go to a program that is ending.
    connection = undefined
  }

  const stopWhenIdle = () => {
    clearTimeout(idle)
    idle = setTimeout(() => {
      if (threads.size || connection?.pending.size || isSigningIn) stopWhenIdle()
      else stop()
    }, idleTime)
  }

  const ask = (to: Connection, method: string, params: object) =>
    new Promise<unknown>((resolve, reject) => {
      const id = ++lastId
      to.pending.set(id, { resolve, reject })
      to.tool.write({ id, method, params })
    })

  const connect = () => {
    if (connection) return connection
    const pending: Connection['pending'] = new Map()
    const tool = new Tool('chatgpt', args, folders, {
      line(line) {
        const sent = parseLine(line)
        // A plain notice
        if (sent === undefined) return
        const { id, method, params = {}, result, error } = understand('chatgpt', 'a message', message, sent) ?? {}
        if (typeof id === 'number' && !method) {
          const request = pending.get(id)
          pending.delete(id)
          if (error) request?.reject(new Error(error.message))
          else request?.resolve(result)
        } else if (id !== undefined) {
          // Codex asks before it runs something. A chat never runs anything.
          tool.write({ id, error: { code: -32601, message: 'Not available in this chat.' } })
        } else if (method === 'account/login/completed') {
          isSigningIn = false
          onSignInEnd()
        } else if (method && typeof params.threadId === 'string') {
          threads.get(params.threadId)?.notify(method, params)
        }
      },
      end(error) {
        pending.forEach((request) => request.reject(new Error(error || 'Codex stopped unexpectedly.')))
        // After a planned stop, the threads and the sign-in belong to the next program.
        if (connection !== created) return
        connection = undefined
        isSigningIn = false
        clearTimeout(idle)
        const open = [...threads.values()]
        threads.clear()
        open.forEach((thread) => thread.exit(error))
        onSignInEnd()
      },
    })
    const created: Connection = { tool, pending, ready: Promise.resolve() }
    created.ready = ask(created, 'initialize', { clientInfo: { name: 'pak-chat', title: 'Pak.Chat', version: '0.1' } })
      .then(() => tool.write({ method: 'initialized' }))
    connection = created
    return created
  }

  return {
    threads,
    async request<T>(method: string, params: object, schema: z.ZodType<T>) {
      const current = connect()
      stopWhenIdle()
      if (method === 'account/login/start') isSigningIn = true
      else if (method === 'account/login/cancel') isSigningIn = false
      await current.ready
      return schema.parse(await ask(current, method, params))
    },
    stop,
  }
}

export type CodexServer = ReturnType<typeof createCodexServer>
