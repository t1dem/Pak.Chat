import { lookup } from 'node:dns'
import type { IncomingMessage } from 'node:http'
import { get } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { Readable } from 'node:stream'
import type { z } from 'zod'

const agent = 'Mozilla/5.0 (compatible; desktop-chat)'

const home = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3],
] as const) home.addSubnet(address, prefix)
for (const [address, prefix] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) home.addSubnet(address, prefix, 'ipv6')

export const isPublicAddress = (address: string) => {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address
  return !home.check(v4, isIP(v4) === 6 ? 'ipv6' : 'ipv4')
}

/** A page can talk a model into asking for any address, so the user's own network stays out of reach. */
const publicLookup: LookupFunction = (host, options, done) => {
  lookup(host, { ...options, all: true }, (error, found) => {
    const [first, ...rest] = error ? [] : found.filter(({ address }) => isPublicAddress(address))
    if (!first) return done(error ?? new Error('Not a public address'), '')
    if (options.all) done(null, [first, ...rest])
    else done(null, first.address, first.family)
  })
}

export async function open(address: string, referer?: string, hops = 5): Promise<{ url: URL; response: IncomingMessage }> {
  const url = new URL(address)
  if (url.protocol === 'http:') url.protocol = 'https:'
  if (url.protocol !== 'https:' || url.port || isIP(url.hostname.replace(/[[\]]/g, ''))) throw new Error('Not a public address')
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    get(url, { lookup: publicLookup, signal: AbortSignal.timeout(10_000), headers: { 'user-agent': agent, 'accept-encoding': 'identity', ...(referer && { referer }) } }, resolve).on('error', reject)
  })
  const { statusCode = 0, headers } = response
  if (statusCode >= 300 && statusCode < 400 && headers.location && hops) {
    response.destroy()
    return open(new URL(headers.location, url).href, referer, hops - 1)
  }
  if (statusCode !== 200) {
    response.destroy()
    throw new Error(`Status ${statusCode}`)
  }
  return { url, response }
}

/** Reads a short JSON answer of a public service. */
export async function readJson<T>(address: string, schema: z.ZodType<T>) {
  const { response } = await open(address)
  let text = ''
  for await (const chunk of response.setEncoding('utf8') as AsyncIterable<string>) {
    text += chunk
    if (text.length > 2_000_000) throw new Error('Too large')
  }
  return schema.parse(JSON.parse(text))
}

/** Loads a picture for a site that shows it only on its own pages, or only without encryption. */
export async function loadPhoto(address: string) {
  const { response } = await open(address, `${new URL(address).origin}/`)
  const type = response.headers['content-type'] ?? ''
  if (!type.startsWith('image/')) {
    response.destroy()
    throw new Error('Not a picture')
  }
  return new Response(Readable.toWeb(response) as ReadableStream, {
    headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'max-age=86400' },
  })
}
