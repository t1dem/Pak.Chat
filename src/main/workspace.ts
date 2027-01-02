import { mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { choiceSchema, providers, type AppEvent, type Provider } from '@shared/types'
import { createAccounts } from './accounts'
import { connectClaude } from './agents/claude-connection'
import { connectCodex } from './agents/codex-connection'
import type { Connection } from './agents/connection'
import type { ToolFolders } from './agents/tool'
import { createChats } from './chat/chats'
import { createStore } from './chat/store'
import type { ToolsServer } from './chat/tools-server'
import { openDatabase } from './db'
import { createFiles } from './files'
import { createUsage, type Prices, type Spent } from './usage'

type Options = {
  folder: string
  programs: string
  ownTool: ToolFolders['own']
  tools: ToolsServer
  followUp: () => 'steer' | 'queue'
  readsOtherChats: () => boolean
  isViewing: (chatId: string) => boolean
  openPage: (url: string) => void
  emit: (event: AppEvent) => void
  onRunningChange: () => void
  prices: () => Promise<Prices>
}

/** Everything that belongs to one profile: its chats, files and sign-ins. */
export function openWorkspace({ folder, programs, ownTool, tools, followUp, readsOtherChats, isViewing, openPage, emit, onRunningChange, prices }: Options) {
  const folders: ToolFolders = { work: join(folder, 'empty'), claude: join(folder, 'claude'), codex: join(folder, 'codex'), programs, own: ownTool }
  for (const path of [folders.work, folders.claude, folders.codex, join(folder, 'files')]) mkdirSync(path, { recursive: true })

  const db = openDatabase(join(folder, 'chats.db'))
  const store = createStore(db)
  const usage = createUsage(db, prices)
  let isClosed = false
  /** A program may still report after the database is gone. */
  const onSpent = (provider: Provider) => (spent: Spent) => void (isClosed || usage.add(provider, spent))
  const files = createFiles(join(folder, 'files'))
  /** Where a model may write while it looks into the files of a chat. */
  const workFolder = (chatId: string) => join(folder, 'work', chatId)
  const connections: Record<Provider, Connection> = {
    claude: connectClaude(folders, onSpent('claude')),
    chatgpt: connectCodex(folders, onSpent('chatgpt')),
  }

  const accounts = createAccounts({
    folders, connections, store, openPage,
    onChange: (all) => emit({ type: 'accounts', accounts: all }),
    beforeSignOut: (provider) => chats.closeProvider(provider),
  })

  const chats = createChats({
    store, files, tools, followUp, readsOtherChats, isViewing, emit, onRunningChange,
    startAgent: (options) => connections[options.choice.provider].start(options),
    deleteSession: (provider, id) => connections[provider].deleteSession(id),
    quickChoice: accounts.quickChoice,
    onSignedOut: (provider) => void accounts.refresh(provider),
    openDisk(chatId) {
      mkdirSync(workFolder(chatId), { recursive: true })
      return { files: files.folder, programs, work: workFolder(chatId) }
    },
    removeDisk: (chatId) => void rm(workFolder(chatId), { recursive: true, force: true }),
  })

  void files.removeUnused(store.usedFiles())
  for (const provider of providers) void accounts.refresh(provider)

  return {
    chats, files, accounts, usage,
    lastChoice: () => store.value('lastChoice', choiceSchema),
    close() {
      isClosed = true
      chats.shutdown()
      for (const provider of providers) connections[provider].close()
      db.close()
    },
  }
}

export type OpenWorkspace = ReturnType<typeof openWorkspace>
