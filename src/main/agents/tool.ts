import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { delimiter, join } from 'node:path'
import { type Provider, toolNames } from '@shared/types'
import { errorText, log } from '../log'
import { platform } from '../platform'

const commands: Record<Provider, string> = { claude: 'claude', chatgpt: 'codex' }

/**
 * The folders a profile gives to the providers' programs. They keep the sign-in there themselves.
 * `programs` is the same for all: what comes with the app for a model to use in its terminal.
 * `own` finds the copy of a provider's program that this app has installed.
 */
export type ToolFolders = {
  work: string
  claude: string
  codex: string
  programs: string
  own: (provider: Provider) => string | undefined
}

export class NotInstalled extends Error {
  override message = 'not installed'
}

/** The app's own copy comes first: it is there only because the user had none, or one that didn't start. */
function find(provider: Provider, { own }: ToolFolders) {
  const folders = [...platform.toolFolders, ...(process.env.PATH ?? '').split(delimiter)].filter(Boolean)
  for (const path of [own(provider), ...folders.map((folder) => join(folder, platform.toolFile(commands[provider])))]) {
    if (!path) continue
    try {
      accessSync(path, constants.X_OK)
      return path
    } catch {}
  }
}

export const isInstalled = (provider: Provider, folders: ToolFolders) => find(provider, folders) !== undefined

function environment(folders: ToolFolders) {
  // An inherited API key would silently bill the user instead of using their plan.
  const inherited = Object.entries(process.env).filter(([key]) => !/^(ANTHROPIC_|CLAUDE|OPENAI_|CODEX_)/.test(key))
  return {
    ...Object.fromEntries(inherited),
    PATH: [folders.programs, ...platform.toolFolders, process.env.PATH].filter(Boolean).join(delimiter),
    CLAUDE_CONFIG_DIR: folders.claude,
    // Names this app in Claude's requests. The default label of `claude -p`, `sdk-cli`, uses up the
    // 5-hour limit about twice as fast for the same tokens: github.com/anthropics/claude-code/issues/97074
    CLAUDE_CODE_ENTRYPOINT: 'pak-chat',
    CODEX_HOME: folders.codex,
    // Its own update would go to the user's home folder. The app updates this copy itself.
    ...(folders.own('claude') && { DISABLE_AUTOUPDATER: '1' }),
  }
}

/** Programs may print a plain notice between their messages. */
export function parseLine(line: string): unknown {
  try {
    return JSON.parse(line)
  } catch {}
}

const running = new Set<Tool>()

/** Runs a provider's own program, unmodified, and exchanges one JSON object per line with it. */
export class Tool {
  private readonly process
  private buffer: string[] = []
  private errors = ''
  private stopped = false

  constructor(
    provider: Provider,
    args: string[],
    folders: ToolFolders,
    private readonly handlers: { line: (line: string) => void; end: (error: string) => void },
    extra: NodeJS.ProcessEnv = {},
  ) {
    const path = find(provider, folders)
    if (!path) throw new NotInstalled()
    this.process = spawn(path, args, { cwd: folders.work, env: { ...environment(folders), ...extra }, windowsHide: true })
    running.add(this)
    this.process.stdout.setEncoding('utf8').on('data', (chunk: string) => this.receive(chunk))
    this.process.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      this.errors = (this.errors + chunk).slice(-2000)
    })
    // A failed write means the process died, and its end is reported anyway.
    this.process.stdin.on('error', () => {})
    this.process.on('error', (error) => {
      log(`${toolNames[provider]} doesn’t start. ${errorText(error)}`)
      this.end(error.message)
    })
    this.process.on('close', (code, signal) => {
      const error = this.errors.trim()
      // Some commands answer with their code, such as whether somebody is signed in.
      if (!this.stopped && (signal || (code && error))) log(`${toolNames[provider]} ended with ${signal ?? code}. ${error}`)
      this.end(error)
    })
  }

  write(message: object) {
    if (!this.stopped) this.process.stdin.write(`${JSON.stringify(message)}\n`)
  }

  stop() {
    if (this.stopped) return
    this.stopped = true
    this.process.stdin.end()
    this.process.kill()
    setTimeout(() => this.process.kill('SIGKILL'), 3000).unref()
  }

  private receive(chunk: string) {
    // A line can be megabytes long, so its pieces are joined only once it is complete.
    let start = 0
    for (let end = chunk.indexOf('\n'); end >= 0; end = chunk.indexOf('\n', start)) {
      this.buffer.push(chunk.slice(start, end))
      const line = this.buffer.join('')
      this.buffer = []
      start = end + 1
      if (line) this.handlers.line(line)
    }
    if (start < chunk.length) this.buffer.push(chunk.slice(start))
  }

  private end(error: string) {
    if (!running.delete(this)) return
    this.stopped = true
    const rest = this.buffer.join('')
    if (rest) this.handlers.line(rest)
    this.handlers.end(error)
  }
}

export const stopAllTools = () => running.forEach((tool) => tool.stop())

/** Runs a short command to its end and returns what it printed. */
export const runTool = (provider: Provider, args: string[], folders: ToolFolders) =>
  new Promise<string>((resolve) => {
    const lines: string[] = []
    new Tool(provider, args, folders, { line: (line) => lines.push(line), end: () => resolve(lines.join('\n')) })
  })
