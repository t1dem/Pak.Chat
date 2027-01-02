import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { z } from 'zod'
import type { EncodedImage, Files } from '../files'
import { errorText, log } from '../log'
import { formatMessage, type NumberedMessage } from './handoff'
import { findPhotos, type PhotoBrowser } from './photos'

const page = 30_000

const readArguments = z.object({ chat: z.string().optional(), from: z.number().int().min(1).optional(), to: z.number().int().optional() })
const findArguments = z.object({ query: z.string().optional() })
const openArguments = z.object({ chat: z.string().optional(), name: z.string(), offset: z.number().int().min(0).optional() })
const photoArguments = z.object({ query: z.string().optional(), page: z.string().optional(), skip: z.number().int().min(0).optional() }).refine(({ query, page }) => query || page)

const chat = { type: 'string', description: 'Id of another chat. Leave it out for this one.' }

const tools = [
  {
    name: 'read_messages',
    description: 'Shows messages of a chat by number, the first being 1. Without arguments it shows the latest ones. A long answer says which numbers to ask for next.',
    inputSchema: {
      type: 'object',
      properties: { chat, from: { type: 'integer', minimum: 1 }, to: { type: 'integer', minimum: 1 } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'find_chats',
    description: 'Finds other chats of the user by words in their titles and messages, and gives their ids for read_messages. Every word has to be there as written, so one or two word stems find the most. Without a query it lists the latest chats.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'open_file',
    description: 'Opens a file attached to a chat by its name. Long text comes in parts: pass the offset from the previous part to continue.',
    inputSchema: {
      type: 'object',
      properties: { chat, name: { type: 'string' }, offset: { type: 'integer', minimum: 0 } },
      required: ['name'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'find_photos',
    description: 'Finds photos to show in the answer. Give the address of any web page to get every picture on it, or a short English query to search free photo libraries. For news, products, shops and anything recent, search the web first and give the page. The answer lists names such as photo:1a2b3c and shows the pictures on one numbered sheet.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, page: { type: 'string', description: 'https address' }, skip: { type: 'integer', minimum: 0 } },
    },
    annotations: { readOnlyHint: true },
  },
]

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: EncodedImage['mediaType'] }
type Answer = { content: Content[]; isError?: boolean }

const say = (text: string, isError = false): Answer => ({ content: [{ type: 'text', text }], isError })

export function readMessages(messages: NumberedMessage[], { from, to }: Omit<z.infer<typeof readArguments>, 'chat'>) {
  const last = messages.length
  if (!last) return 'The chat has no earlier messages.'
  const shown: string[] = []
  let length = 0
  // Reads forward from `from`, or backward from the latest message.
  const numbers = from
    ? Array.from({ length: Math.max(0, Math.min(to ?? last, last) - from + 1) }, (_, index) => from + index)
    : Array.from({ length: Math.min(to ?? last, last) }, (_, index) => Math.min(to ?? last, last) - index)
  for (const number of numbers) {
    const message = messages[number - 1]
    if (!message) continue
    const text = formatMessage(message)
    if (shown.length && length + text.length > page) {
      shown[from ? 'push' : 'unshift'](`[Message #${number} and ${from ? 'later' : 'earlier'} ones are not shown. Ask for them by number.]`)
      break
    }
    length += text.length
    shown[from ? 'push' : 'unshift'](text)
  }
  return shown.join('\n\n') || `There are only ${last} messages.`
}

async function openFile(messages: NumberedMessage[], files: Files, { name, offset = 0 }: z.infer<typeof openArguments>) {
  const attached = messages.flatMap((message) => message.files)
  // The latest file wins when two share a name.
  const file = attached.findLast((item) => item.name === name)
  if (!file) return say(`No such file. The chat has: ${attached.map((item) => item.name).join(', ') || 'no files'}`, true)
  const path = files.diskPath(file)
  if (path) return say(`The file is at ${path}. If you have no terminal to open it with, the user has to attach it to this chat.`)
  const content: Content[] = []
  const text = await files.text(file)
  if (text) {
    const end = offset + page
    const rest = text.length > end ? `\n[… continues at offset ${end} of ${text.length}]` : ''
    content.push({ type: 'text', text: (text.slice(offset, end) || 'The file ends before this offset.') + rest })
  }
  if (!offset) {
    for (const image of await files.images(file)) content.push({ type: 'image', data: image.data, mimeType: image.mediaType })
  }
  return content.length ? { content } : say('The file is empty.')
}

async function photos(source: ChatSource, request: z.infer<typeof photoArguments>, browser: PhotoBrowser): Promise<Answer> {
  const { photos: found, sheet, left } = await findPhotos(request, browser)
  if (!found.length) return say('No photos found. Try another query or page, or answer without photos.')
  const names = source.keepPhotos(found.map(({ url }) => url))
  const list = found.map(({ title, size }, index) => [`${index + 1}. photo:${names[index]}`, title, size].filter(Boolean).join(' | ')).join('\n')
  const more = left ? `\n\n${left} more: ask again with skip ${(request.skip ?? 0) + 16}.` : ''
  return { content: [{ type: 'text', text: list + more }, ...(sheet ? [{ type: 'image' as const, data: sheet, mimeType: 'image/jpeg' as const }] : [])] }
}

const listChats = (chats: FoundChat[]) => chats
  .map(({ id, title, updated, snippet }) => [`${id} | ${title} | ${new Date(updated).toLocaleString('sv').slice(0, 16)}`, snippet && `  … ${snippet}`].filter(Boolean).join('\n'))
  .join('\n')

export type FoundChat = { id: string; title: string; updated: number; snippet?: string }

export type ChatSource = {
  /** The messages of this chat, or of another one with the given id if it exists. */
  messages: (chatId?: string) => NumberedMessage[] | undefined
  /** Whether the user lets a model into other chats. It can change during a conversation, so it is asked every time. */
  readsOthers: () => boolean
  /** Other chats, the latest first. */
  findChats: (query: string) => FoundChat[]
  files: Files
  /** Remembers addresses and gives each a short name. */
  keepPhotos: (urls: string[]) => string[]
}

const request = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
})

async function body(incoming: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of incoming) {
    chunks.push(chunk)
    size += chunk.length
    if (size > 1_000_000) throw new Error('Too large')
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * A local MCP server through which a model reads the chats of the profile it answers in. Every chat has its
 * own secret address, so a model can't reach other profiles, and web pages can't reach the server.
 */
export function createToolsServer(browser: PhotoBrowser) {
  const sources = new Map<string, ChatSource>()

  const call = async (source: ChatSource, params: Record<string, unknown>) => {
    const noChat = () => say('There is no chat with this id. find_chats lists the chats.', true)
    const notAllowed = () => say('The user does not let you read other chats. They can allow it in Settings, under Chat.', true)
    try {
      if (params.name === 'read_messages') {
        const { chat, ...range } = readArguments.parse(params.arguments ?? {})
        if (chat && !source.readsOthers()) return notAllowed()
        const messages = source.messages(chat?.trim())
        return messages ? say(readMessages(messages, range)) : noChat()
      }
      if (params.name === 'find_chats') {
        if (!source.readsOthers()) return notAllowed()
        const query = findArguments.parse(params.arguments ?? {}).query?.trim() ?? ''
        return say(listChats(source.findChats(query)) || (query ? 'No chats found. Try one shorter word, or no query to see the latest chats.' : 'There are no other chats.'))
      }
      if (params.name === 'open_file') {
        const file = openArguments.parse(params.arguments)
        if (file.chat && !source.readsOthers()) return notAllowed()
        const messages = source.messages(file.chat?.trim())
        return messages ? await openFile(messages, source.files, file) : noChat()
      }
      if (params.name === 'find_photos') return await photos(source, photoArguments.parse(params.arguments), browser)
    } catch (error) {
      log(`The tool ${params.name} failed. ${errorText(error)}`)
      return say(error instanceof z.ZodError ? 'Invalid arguments.' : params.name === 'find_photos' ? 'The photos could not be loaded.' : 'The file could not be read.', true)
    }
    return say('No such tool.', true)
  }

  const server = createServer(async (incoming, outgoing) => {
    const { port } = server.address() as AddressInfo
    const source = sources.get(incoming.url?.slice(1) ?? '')
    const isLocal = incoming.headers.host === `127.0.0.1:${port}` && !incoming.headers.origin
    if (!source || !isLocal) return void outgoing.writeHead(404).end()
    if (incoming.method !== 'POST') return void outgoing.writeHead(405).end()
    try {
      const { id, method, params = {} } = request.parse(JSON.parse(await body(incoming)))
      if (id === undefined) return void outgoing.writeHead(202).end()
      const reply = (value: object) =>
        outgoing.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, ...value }))
      switch (method) {
        case 'initialize':
          return void reply({
            result: {
              protocolVersion: params.protocolVersion ?? '2025-06-18',
              capabilities: { tools: {} },
              serverInfo: { name: 'chat', version: '1' },
            },
          })
        case 'ping': return void reply({ result: {} })
        case 'tools/list': return void reply({ result: { tools } })
        case 'tools/call': return void reply({ result: await call(source, params) })
        default: reply({ error: { code: -32601, message: 'Method not found' } })
      }
    } catch (error) {
      log(`A model’s request to the chat tools failed. ${errorText(error)}`)
      if (!outgoing.headersSent) outgoing.writeHead(400)
      outgoing.end()
    }
  })

  const listening = new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })

  return {
    async register(source: ChatSource) {
      const token = randomBytes(24).toString('hex')
      sources.set(token, source)
      return { url: `http://127.0.0.1:${await listening}/${token}`, dispose: () => void sources.delete(token) }
    },
    close: () => server.close(),
  }
}

export type ToolsServer = ReturnType<typeof createToolsServer>
