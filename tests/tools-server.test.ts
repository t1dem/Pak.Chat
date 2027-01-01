import { expect, test } from 'vitest'
import type { Files } from '../src/main/files'
import { createToolsServer } from '../src/main/chat/tools-server'

test('other chats stay closed while the user wants it', async () => {
  let readsOthers = true
  const server = createToolsServer({ list: async () => [], check: async (photos) => ({ photos }) })
  const { url } = await server.register({
    messages: () => [], findChats: () => [{ id: 'other', title: 'Beets', updated: 0 }], readsOthers: () => readsOthers,
    files: {} as Files, keepPhotos: () => [],
  })
  const call = async (name: string, args: object) =>
    (await fetch(url, { method: 'POST', body: JSON.stringify({ id: 1, method: 'tools/call', params: { name, arguments: args } }) })).text()
  expect(await call('find_chats', {})).toContain('Beets')
  readsOthers = false
  for (const answer of [await call('find_chats', {}), await call('read_messages', { chat: 'other' }), await call('open_file', { chat: 'other', name: 'a.pdf' })]) {
    expect(answer).toContain('does not let you')
  }
  expect(await call('read_messages', {})).not.toContain('does not let you')
  server.close()
})
