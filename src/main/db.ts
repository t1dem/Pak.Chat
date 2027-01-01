import { DatabaseSync } from 'node:sqlite'

/** Each entry moves the database one version up. Entries never change once they have shipped. */
const migrations = [
  `
  create table chats (
    id text primary key,
    title text not null,
    titled integer not null default 0,
    is_branch integer not null default 0,
    created integer not null,
    updated integer not null,
    pinned_at integer,
    archived_at integer,
    unread integer not null default 0,
    choice text,
    active_root text,
    draft text,
    queue_held integer not null default 0
  ) strict;

  create table messages (
    seq integer primary key autoincrement,
    id text not null unique,
    chat_id text not null references chats(id) on delete cascade,
    parent_id text,
    active_child text,
    role text not null,
    state text not null,
    error text,
    parts text not null,
    files text not null,
    choice text,
    created integer not null,
    session_id text,
    session_ref text
  ) strict;
  create index messages_by_parent on messages(chat_id, parent_id);
  create index messages_by_session on messages(session_id);

  create table queue (
    seq integer primary key autoincrement,
    id text not null unique,
    chat_id text not null references chats(id) on delete cascade,
    text text not null,
    files text not null,
    mode text not null
  ) strict;
  create index queue_by_chat on queue(chat_id);

  -- Conversations the providers keep on their side. head_id is the message a session ends with,
  -- or null while an answer is being written and after an answer that was cut off.
  create table sessions (
    id text primary key,
    provider text not null,
    chat_id text,
    head_id text
  ) strict;

  create table kv (key text primary key, value text not null) strict;
  create virtual table search using fts5(text, chat_id unindexed, message_id unindexed, tokenize='trigram');
  `,
  'alter table chats add column position integer;',
  `
  create table usage (
    at integer not null,
    provider text not null,
    model text not null,
    input integer not null,
    cache_read integer not null,
    cache_write integer not null,
    output integer not null,
    searches integer not null,
    cost real
  ) strict;
  create index usage_by_time on usage(at);
  `,
]

export function openDatabase(path: string) {
  const db = new DatabaseSync(path)
  db.exec('pragma journal_mode = wal; pragma synchronous = normal; pragma foreign_keys = on;')
  const version = Number(db.prepare('pragma user_version').get()?.user_version ?? 0)
  for (const [index, migration] of migrations.entries()) {
    if (index < version) continue
    transaction(db, () => {
      db.exec(migration)
      db.exec(`pragma user_version = ${index + 1}`)
    })
  }
  return db
}

export function transaction<T>(db: DatabaseSync, run: () => T) {
  if (db.isTransaction) return run()
  db.exec('begin')
  try {
    const result = run()
    db.exec('commit')
    return result
  } catch (error) {
    db.exec('rollback')
    throw error
  }
}
