import { mkdirSync } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { choiceSchema, type AppEvent, type Provider } from '@shared/types'
import { z } from 'zod'
import { createAccounts } from './accounts'
import { startClaude } from './agents/claude'
import { startCodex } from './agents/codex'
import { createCodexServer } from './agents/codex-server'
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
  const codex = createCodexServer(folders, () => accounts.onSignInEnd())

  const deleteSession = async (provider: Provider, id: string) => {
    if (provider === 'chatgpt') {
      // Codex keeps a conversation as long as another one continues it, so this may work only later.
      return codex.request('thread/delete', { threadId: id }, z.unknown()).then(() => true, () => false)
    }
    const projects = join(folders.claude, 'projects')
    for (const project of await readdir(projects).catch(() => [])) {
      await rm(join(projects, project, `${id}.jsonl`), { force: true })
      await rm(join(projects, project, id), { recursive: true, force: true })
    }
    return true
  }

  const accounts = createAccounts({
    folders, codex, store, openPage,
    onChange: (all) => emit({ type: 'accounts', accounts: all }),
    beforeSignOut: (provider) => chats.closeProvider(provider),
  })

  const chats = createChats({
    store, files, tools, followUp, readsOtherChats, isViewing, emit, onRunningChange, deleteSession,
    startAgent: (options) => (options.choice.provider === 'claude' ? startClaude(options, folders, onSpent('claude')) : startCodex(options, codex, onSpent('chatgpt'))),
    quickChoice: accounts.quickChoice,
    onSignedOut: (provider) => void accounts.refresh(provider),
    openDisk(chatId) {
      mkdirSync(workFolder(chatId), { recursive: true })
      return { files: files.folder, programs, work: workFolder(chatId) }
    },
    removeDisk: (chatId) => void rm(workFolder(chatId), { recursive: true, force: true }),
  })

  void files.removeUnused(store.usedFiles())
  void accounts.refresh('claude')
  void accounts.refresh('chatgpt')

  return {
    chats, files, accounts, usage,
    lastChoice: () => store.value('lastChoice', choiceSchema),
    close() {
      isClosed = true
      chats.shutdown()
      codex.stop()
      db.close()
    },
  }
}

export type OpenWorkspace = ReturnType<typeof openWorkspace>
