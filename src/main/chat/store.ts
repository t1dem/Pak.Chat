import { randomUUID } from 'node:crypto'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import { type Arrangement,
  choiceSchema, draftSchema, fileSchema, messageStates, messageText, partSchema, providerSchema,
  type ChatSummary, type Draft, type FileRef, type Message, type ModelChoice, type Provider, type Queue,
  type QueuedMessage, type SearchResult,
} from '@shared/types'
import { z } from 'zod'
import { transaction } from '../db'

type Row = Record<string, SQLOutputValue>

const text = (value: SQLOutputValue | undefined) => (typeof value === 'string' ? value : undefined)
const number = (value: SQLOutputValue | undefined) => Number(value ?? 0)
const json = <T>(schema: z.ZodType<T>, value: SQLOutputValue | undefined) =>
  typeof value === 'string' ? schema.parse(JSON.parse(value)) : undefined

/** A message with its place in the chat and in the provider's own conversation. */
export type StoredMessage = Omit<Message, 'versions'> & {
  chatId: string
  parentId?: string
  sessionId?: string
  /** Where the provider can cut its conversation right after this message. */
  sessionRef?: string
}

export type NewMessage = Pick<StoredMessage, 'role' | 'parts'> & Partial<StoredMessage>

export type StoredChat = {
  id: string
  title: string
  titled: boolean
  choice?: ModelChoice
  held: boolean
}

/**
 * The chats of one profile. Messages form a tree: a retried answer and an edited message are
 * siblings of the original, and `active_child` marks the version the user looks at.
 */
export function createStore(db: DatabaseSync) {
  const cache = new Map<string, ReturnType<typeof db.prepare>>()
  const sql = (query: string) => {
    const cached = cache.get(query)
    if (cached) return cached
    const statement = db.prepare(query)
    cache.set(query, statement)
    return statement
  }

  const readMessage = (row: Row): StoredMessage => ({
    id: String(row.id),
    chatId: String(row.chat_id),
    parentId: text(row.parent_id),
    role: row.role === 'user' ? 'user' : 'assistant',
    state: messageStates.find((state) => state === row.state) ?? 'done',
    error: text(row.error),
    parts: json(z.array(partSchema), row.parts) ?? [],
    files: json(z.array(fileSchema), row.files) ?? [],
    choice: json(choiceSchema, row.choice),
    created: number(row.created),
    sessionId: text(row.session_id),
    sessionRef: text(row.session_ref),
  })

  const readSummary = (row: Row): Omit<ChatSummary, 'running'> => ({
    id: String(row.id),
    title: String(row.title),
    isBranch: row.is_branch === 1,
    provider: json(choiceSchema, row.choice)?.provider,
    created: number(row.created),
    updated: number(row.updated),
    pinnedAt: row.pinned_at === null ? undefined : number(row.pinned_at),
    position: row.position === null ? undefined : number(row.position),
    archived: row.archived_at !== null,
    unread: row.unread === 1,
  })

  const setActive = (chatId: string, parentId: string | undefined, childId: string | null) => {
    if (parentId) sql('update messages set active_child = ? where id = ?').run(childId, parentId)
    else sql('update chats set active_root = ? where id = ?').run(childId, chatId)
  }

  const message = (id: string) => {
    const row = sql('select * from messages where id = ?').get(id)
    return row && readMessage(row)
  }

  const index = (item: Pick<StoredMessage, 'id' | 'chatId' | 'parts'>) => {
    sql('delete from search where message_id = ?').run(item.id)
    const content = messageText(item)
    if (content) sql('insert into search (text, chat_id, message_id) values (?, ?, ?)').run(content, item.chatId, item.id)
  }

  const insertMessage = (chatId: string, item: NewMessage) => {
    const id = item.id ?? randomUUID()
    sql(`insert into messages
      (id, chat_id, parent_id, role, state, error, parts, files, choice, created, session_id, session_ref)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, chatId, item.parentId ?? null, item.role, item.state ?? 'done', item.error ?? null, JSON.stringify(item.parts),
      JSON.stringify(item.files ?? []), item.choice ? JSON.stringify(item.choice) : null, item.created ?? Date.now(),
      item.sessionId ?? null, item.sessionRef ?? null,
    )
    setActive(chatId, item.parentId, id)
    if (item.state !== 'streaming') index({ id, chatId, parts: item.parts })
    return id
  }

  /** From the first message to the given one. */
  const pathTo = (id: string) =>
    sql(`with recursive path(id, parent_id, depth) as (
        select id, parent_id, 0 from messages where id = ?
        union all
        select m.id, m.parent_id, depth + 1 from messages m join path on m.id = path.parent_id
      ) select messages.* from path join messages using (id) order by depth desc`)
      .all(id).map(readMessage)

  /** The messages the user sees, in order. */
  const activePath = (chatId: string) =>
    sql(`with recursive path(id, next, depth) as (
        select m.id, m.active_child, 0 from chats join messages m on m.id = chats.active_root where chats.id = ?
        union all
        select m.id, m.active_child, depth + 1 from messages m join path on m.id = path.next
      ) select messages.* from path join messages using (id) order by depth`)
      .all(chatId).map(readMessage)

  const store = {
    transaction: <T>(run: () => T) => transaction(db, run),

    // Chats

    chats: () =>
      sql('select * from chats order by updated desc').all().map(readSummary),

    summary(id: string) {
      const row = sql('select * from chats where id = ?').get(id)
      return row && readSummary(row)
    },

    chat(id: string): StoredChat | undefined {
      const row = sql('select * from chats where id = ?').get(id)
      return row && {
        id,
        title: String(row.title),
        titled: row.titled === 1,
        choice: json(choiceSchema, row.choice),
        held: row.queue_held === 1,
      }
    },

    createChat(title: string, options: { choice?: ModelChoice; titled?: boolean; isBranch?: boolean } = {}) {
      const id = randomUUID()
      const now = Date.now()
      sql('insert into chats (id, title, titled, is_branch, created, updated, choice) values (?, ?, ?, ?, ?, ?, ?)')
        .run(id, title, options.titled ? 1 : 0, options.isBranch ? 1 : 0, now, now, options.choice ? JSON.stringify(options.choice) : null)
      return id
    },

    deleteChat: (id: string) =>
      store.transaction(() => {
        sql('delete from search where chat_id = ?').run(id)
        sql('update sessions set chat_id = null, head_id = null where chat_id = ?').run(id)
        sql('delete from chats where id = ?').run(id)
      }),

    setTitle: (id: string, title: string, titled: boolean) =>
      sql('update chats set title = ?, titled = ? where id = ?').run(title, titled ? 1 : 0, id),
    setChoice: (id: string, choice: ModelChoice) =>
      sql('update chats set choice = ? where id = ?').run(JSON.stringify(choice), id),
    /** In a list sorted by hand, an unpinned chat comes first, as a new one does. */
    setPinned(id: string, pinned: boolean) {
      const now = Date.now()
      if (pinned) sql('update chats set pinned_at = ? where id = ?').run(now, id)
      else sql('update chats set pinned_at = null, position = case when exists (select 1 from chats where position is not null) then ? end where id = ?').run(now, id)
    },
    arrange: ({ pinned, others = [] }: Arrangement) =>
      store.transaction(() => {
        const now = Date.now()
        // An archived chat is not in the list of pinned ones, but comes back to it.
        sql('update chats set position = null, pinned_at = case when archived_at is null then null else pinned_at end').run()
        for (const [index, id] of pinned.entries()) sql('update chats set pinned_at = ? where id = ?').run(now - index, id)
        for (const [index, id] of others.entries()) sql('update chats set position = ? where id = ?').run(now - index, id)
      }),
    setArchived: (id: string, archived: boolean) =>
      sql('update chats set archived_at = ? where id = ?').run(archived ? Date.now() : null, id),
    setUnread: (id: string, unread: boolean) =>
      sql('update chats set unread = ? where id = ?').run(unread ? 1 : 0, id),
    touch: (id: string) => sql('update chats set updated = ? where id = ?').run(Date.now(), id),

    // Messages

    message,
    insertMessage,
    pathTo,
    activePath,

    updateMessage(item: StoredMessage) {
      sql('update messages set state = ?, error = ?, parts = ?, session_id = ?, session_ref = ? where id = ?').run(
        item.state, item.error ?? null, JSON.stringify(item.parts), item.sessionId ?? null, item.sessionRef ?? null, item.id,
      )
      if (item.state !== 'streaming') index(item)
    },

    hasReplies: (id: string) => sql('select 1 from messages where parent_id = ? limit 1').get(id) !== undefined,

    /** Removes a message that has no replies. */
    deleteMessage(item: StoredMessage) {
      sql('delete from search where message_id = ?').run(item.id)
      sql('delete from messages where id = ?').run(item.id)
      const sibling = sql('select id from messages where chat_id = ? and parent_id is ? order by seq desc limit 1')
        .get(item.chatId, item.parentId ?? null)
      setActive(item.chatId, item.parentId, text(sibling?.id) ?? null)
    },

    /** Ids of every version of the messages in a chat, oldest first, by parent. */
    versions(chatId: string) {
      const byParent = new Map<string | undefined, string[]>()
      for (const row of sql('select id, parent_id from messages where chat_id = ? order by seq').all(chatId)) {
        const parent = text(row.parent_id)
        const siblings = byParent.get(parent)
        if (siblings) siblings.push(String(row.id))
        else byParent.set(parent, [String(row.id)])
      }
      return byParent
    },

    /** Makes the path to a message the visible one. */
    activate: (id: string) =>
      store.transaction(() => {
        for (const item of pathTo(id)) setActive(item.chatId, item.parentId, item.id)
      }),

    /** Answers that were being written when the app ended. */
    stopUnfinished: () => sql(`update messages set state = 'stopped' where state = 'streaming'`).run(),

    // Queue

    queue(chatId: string): Queue {
      const items = sql('select * from queue where chat_id = ? order by seq').all(chatId).map((row): QueuedMessage => ({
        id: String(row.id),
        text: String(row.text),
        files: json(z.array(fileSchema), row.files) ?? [],
        mode: row.mode === 'steer' ? 'steer' : 'queue',
      }))
      return { items, held: items.length > 0 && sql('select queue_held from chats where id = ?').get(chatId)?.queue_held === 1 }
    },
    enqueue(chatId: string, item: Omit<QueuedMessage, 'id'>) {
      const id = randomUUID()
      sql('insert into queue (id, chat_id, text, files, mode) values (?, ?, ?, ?, ?)')
        .run(id, chatId, item.text, JSON.stringify(item.files), item.mode)
      return { ...item, id }
    },
    setQueueMode: (id: string, mode: QueuedMessage['mode']) => sql('update queue set mode = ? where id = ?').run(mode, id),
    dequeue: (id: string) => sql('delete from queue where id = ?').run(id),
    holdQueue: (chatId: string, held: boolean) =>
      sql('update chats set queue_held = ? where id = ?').run(held ? 1 : 0, chatId),
    /** After a restart nothing is sent until the user says so. */
    holdQueues() {
      sql(`update queue set mode = 'queue'`).run()
      sql('update chats set queue_held = 1 where id in (select chat_id from queue)').run()
    },

    // Provider sessions

    /** The message a session ends with. Continuing it from anywhere else needs a fork. */
    sessionHead: (id: string) => text(sql('select head_id from sessions where id = ?').get(id)?.head_id),
    setSession: (id: string, provider: Provider, chatId: string, headId: string | null) =>
      sql(`insert into sessions (id, provider, chat_id, head_id) values (?, ?, ?, ?)
        on conflict(id) do update set chat_id = excluded.chat_id, head_id = excluded.head_id`).run(id, provider, chatId, headId),
    /** Sessions of deleted chats that no remaining message can continue. */
    orphanSessions: () =>
      sql(`select id, provider from sessions where chat_id is null
        and not exists (select 1 from messages where session_id = sessions.id)`)
        .all().map((row) => ({ id: String(row.id), provider: providerSchema.parse(row.provider) })),
    forgetSession: (id: string) => sql('delete from sessions where id = ?').run(id),

    // Drafts and small values

    draft: (chatId: string) => json(draftSchema, sql('select draft from chats where id = ?').get(chatId)?.draft),
    setDraft: (chatId: string, draft: Draft | undefined) =>
      sql('update chats set draft = ? where id = ?').run(draft ? JSON.stringify(draft) : null, chatId),
    value: <T>(key: string, schema: z.ZodType<T>) => json(schema, sql('select value from kv where key = ?').get(key)?.value),
    setValue(key: string, value: unknown) {
      if (value === undefined) sql('delete from kv where key = ?').run(key)
      else sql('insert into kv (key, value) values (?, ?) on conflict(key) do update set value = excluded.value')
        .run(key, JSON.stringify(value))
    },

    /** Ids of all files that a message, a queue or a draft still uses. */
    usedFiles() {
      const files: FileRef[] = []
      for (const table of ['messages', 'queue']) {
        for (const row of db.prepare(`select files from ${table} where files <> '[]'`).iterate()) {
          files.push(...(json(z.array(fileSchema), row.files) ?? []))
        }
      }
      for (const row of db.prepare('select draft from chats where draft is not null').iterate()) {
        files.push(...(json(draftSchema, row.draft)?.files ?? []))
      }
      files.push(...(store.value('newDraft', draftSchema)?.files ?? []))
      return new Set(files.map((file) => file.id))
    },

    search(query: string, limit = 40): SearchResult[] {
      const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean)
      if (!words.length) return []
      const titles = sql('select id, title from chats order by updated desc').all()
        .map((row) => ({ chatId: String(row.id), title: String(row.title) }))
      const found: SearchResult[] = titles.filter(({ title }) => {
        const lower = title.toLocaleLowerCase()
        return words.every((word) => lower.includes(word))
      })
      // The trigram index can't answer for anything shorter.
      const indexed = words.filter((word) => word.length >= 3)
      if (indexed.length) {
        const match = indexed.map((word) => `"${word.replaceAll('"', '""')}"`).join(' ')
        const rows = sql(`select search.chat_id, message_id, title, snippet(search, 0, '', '', '…', 40) as snippet
          from search join chats on chats.id = search.chat_id where search match ? order by chats.updated desc limit ?`)
          .all(match, limit)
        found.push(...rows.map((row) => ({
          chatId: String(row.chat_id),
          messageId: String(row.message_id),
          title: String(row.title),
          snippet: String(row.snippet).replace(/\s+/g, ' '),
        })))
      }
      return found.slice(0, limit)
    },
  }
  return store
}

export type Store = ReturnType<typeof createStore>

