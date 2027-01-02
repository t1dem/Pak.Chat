import type { DatabaseSync } from 'node:sqlite'
import { readFile, writeFile } from 'node:fs/promises'
import { type Provider, providers, providerSchema, type TokenTypes, type UsageEntry } from '@shared/types'
import { z } from 'zod'
import { errorText, log } from './log'

/** What one answer, or a part of it, has taken. */
export type Spent = {
  model: string
  tokens: TokenTypes
  searches?: number
  /** What the provider's program says it costs, in dollars. Codex doesn't say. */
  cost?: number
}

/** Dollars for a million tokens. */
const rateSchema = z.object({ input: z.number(), output: z.number(), cache_read: z.number().optional(), cache_write: z.number().optional() })
type Rate = z.infer<typeof rateSchema>
const priceSchema = rateSchema.extend({ tiers: z.array(rateSchema.extend({ tier: z.object({ type: z.string(), size: z.number() }) })).optional() })
const pricesSchema = z.record(z.string(), priceSchema)
export type Prices = z.infer<typeof pricesSchema>

const catalog = 'https://models.dev/api.json'
const catalogSchema = z.record(z.string(), z.object({ models: z.record(z.string(), z.object({ cost: z.unknown().optional() })) }))
const catalogNames: Record<Provider, string> = { claude: 'anthropic', chatgpt: 'openai' }
const day = 86_400_000

/** The list prices of all providers, kept in a file and renewed once a day. */
export function createPrices(path: string, load: typeof fetch = fetch) {
  const saved = z.object({ time: z.number(), prices: pricesSchema })
  let known: z.infer<typeof saved> | undefined
  let renewal: Promise<void> | undefined

  const renew = async () => {
    const response = await load(catalog, { signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`Status ${response.status}`)
    const catalogs = catalogSchema.parse(await response.json())
    const prices: Prices = {}
    for (const provider of providers) {
      for (const [model, { cost }] of Object.entries(catalogs[catalogNames[provider]]?.models ?? {})) {
        const price = priceSchema.safeParse(cost).data
        if (price) prices[model] = price
      }
    }
    known = { time: Date.now(), prices }
    await writeFile(path, JSON.stringify(known))
  }

  return async (): Promise<Prices> => {
    known ??= await readFile(path, 'utf8').then((text) => saved.parse(JSON.parse(text))).catch(() => undefined)
    if (!known || Date.now() - known.time > day) {
      renewal ??= renew().catch((error: unknown) => log(`The prices couldn’t be loaded. ${errorText(error)}`)).finally(() => (renewal = undefined))
      // Old prices are good enough until the new ones are there.
      if (!known) await renewal
    }
    return known?.prices ?? {}
  }
}

const searchPrice = 0.01
/** How the prices of Claude's tokens relate to each other, for a model whose own are not known yet. */
const usualRate: Rate = { input: 1, output: 5, cache_read: 0.1 }

const cacheWriteRates: Record<Provider, (rate: Rate) => number> = {
  // Claude Code keeps its cache for an hour, which costs twice the input.
  claude: (rate) => rate.input * 2,
  chatgpt: (rate) => rate.cache_write ?? rate.input,
}

/** What the tokens cost, by type. Without a price of the model and without a total there is no answer. */
export function costOf(provider: Provider, { model, tokens, searches = 0, cost }: Spent, prices: Prices): UsageEntry['cost'] {
  const price = prices[model] ?? prices[model.replace(/-\d{8}$/, '')]
  if (!price && cost === undefined) return
  const context = tokens.input + tokens.cacheRead + tokens.cacheWrite
  const tier = price?.tiers?.filter(({ tier }) => tier.type === 'context' && context > tier.size).sort((a, b) => b.tier.size - a.tier.size)[0]
  const rate = (cost === undefined ? tier : undefined) ?? price ?? usualRate
  const parts = {
    input: tokens.input * rate.input / 1e6, output: tokens.output * rate.output / 1e6,
    cacheRead: tokens.cacheRead * (rate.cache_read ?? rate.input) / 1e6, cacheWrite: tokens.cacheWrite * cacheWriteRates[provider](rate) / 1e6,
  }
  const search = searches * searchPrice
  if (cost === undefined) return { ...parts, search }
  const sum = parts.input + parts.output + parts.cacheRead + parts.cacheWrite
  const scale = sum ? Math.max(0, cost - search) / sum : 0
  return {
    input: parts.input * scale, output: parts.output * scale, cacheRead: parts.cacheRead * scale, cacheWrite: parts.cacheWrite * scale,
    search: Math.min(search, cost),
  }
}

/** How much the models of a profile have been used. It stays when a chat is deleted. */
export function createUsage(db: DatabaseSync, readPrices: () => Promise<Prices>) {
  const insert = db.prepare('insert into usage (at, provider, model, input, cache_read, cache_write, output, searches, cost) values (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const select = db.prepare('select * from usage where at >= ? order by at')
  return {
    add(provider: Provider, { model, tokens, searches = 0, cost }: Spent) {
      insert.run(Date.now(), provider, model, tokens.input, tokens.cacheRead, tokens.cacheWrite, tokens.output, searches, cost ?? null)
    },

    /** Everything since then, added up by hour and model. */
    async since(time: number): Promise<UsageEntry[]> {
      const prices = await readPrices()
      const entries = new Map<string, UsageEntry>()
      for (const row of select.all(time)) {
        const provider = providerSchema.parse(row.provider)
        const model = String(row.model)
        const tokens = { input: Number(row.input), cacheRead: Number(row.cache_read), cacheWrite: Number(row.cache_write), output: Number(row.output) }
        const cost = costOf(provider, { model, tokens, searches: Number(row.searches), cost: row.cost === null ? undefined : Number(row.cost) }, prices)
        const hour = new Date(Number(row.at)).setMinutes(0, 0, 0)
        const key = `${hour}/${model}`
        const entry = entries.get(key)
        entries.set(key, { hour, provider, model, tokens: entry ? add(entry.tokens, tokens) : tokens, cost: entry?.cost && cost ? add(entry.cost, cost) : entry?.cost ?? cost })
      }
      return [...entries.values()]
    },
  }
}

const add = <T extends Record<string, number>>(a: T, b: T) =>
  Object.fromEntries(Object.entries(a).map(([key, value]) => [key, value + (b[key] ?? 0)])) as T
