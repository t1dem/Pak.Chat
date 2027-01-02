import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rename, rm, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, type Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { createZstdDecompress } from 'node:zlib'
import { type Installs, type Provider, providers, providerSchema, toolNames } from '@shared/types'
import { z } from 'zod'
import { errorText, log } from './log'
import { platform } from './platform'

type Load = typeof fetch
type Release = { version: string; address: string; sha256: string }
type Source = {
  /** Where the program is in its folder. */
  program: string
  isArchive: boolean
  newest: (load: Load, signal?: AbortSignal) => Promise<Release>
}

/** The version becomes the name of a folder. */
const version = z.string().regex(/^\d+\.\d+\.\d+$/)
const sha256 = z.string().regex(/^[0-9a-f]{64}$/)

async function request(load: Load, address: string, signal?: AbortSignal) {
  const response = await load(address, { signal })
  if (!response.ok) throw new Error(`Status ${response.status}`)
  return response
}

const claudeReleases = 'https://downloads.claude.ai/claude-code-releases'
const claudeManifest = z.object({ platforms: z.record(z.string(), z.object({ checksum: sha256 })) })

const codexNewest = 'https://releases.openai.com/codex/channels/latest'
const codexRelease = z.object({
  tag_name: z.string(),
  assets: z.array(z.object({ name: z.string(), digest: z.string().nullish(), browser_download_url: z.url({ protocol: /^https$/ }) })),
})

/** The servers that the providers' own install scripts use. */
const sources: Record<Provider, Source> = {
  claude: {
    program: platform.toolFile('claude'),
    isArchive: false,
    async newest(load, signal) {
      // `latest` comes out almost every day, and each one is a large download.
      const number = version.parse((await (await request(load, `${claudeReleases}/stable`, signal)).text()).trim())
      const { platforms } = claudeManifest.parse(await (await request(load, `${claudeReleases}/${number}/manifest.zst.json`, signal)).json())
      const target = `${process.platform}-${process.arch}`
      return { version: number, address: `${claudeReleases}/${number}/${target}/${platform.toolFile('claude')}.zst`, sha256: sha256.parse(platforms[target]?.checksum) }
    },
  },
  chatgpt: {
    program: join('bin', platform.toolFile('codex')),
    isArchive: true,
    async newest(load, signal) {
      const release = codexRelease.parse(await (await request(load, codexNewest, signal)).json())
      const asset = release.assets.find(({ name }) => name === `codex-package-${platform.codexTarget}.tar.zst`)
      if (!asset) throw new Error('No Codex for this computer')
      return {
        version: version.parse(release.tag_name.replace('rust-v', '')), address: asset.browser_download_url,
        sha256: sha256.parse(asset.digest?.replace('sha256:', '')),
      }
    },
  },
}

/** Takes an archive apart while it comes in. */
function unpackTo(folder: string) {
  const tar = spawn('tar', ['-xf', '-', '-C', folder], { stdio: ['pipe', 'ignore', 'ignore'] })
  const end = new Promise<void>((resolve, reject) => {
    tar.on('error', reject).on('close', (code) => (code ? reject(new Error(`tar ended with ${code}`)) : resolve()))
  })
  // It is awaited only after the download, which may fail first.
  end.catch(() => {})
  return { input: tar.stdin as Writable, end }
}

class NoSpace extends Error {}
/** The programs are three to four times as large as their downloads. */
const unpackedSize = 4
const day = 86_400_000

/**
 * Installs the providers' programs into a folder of this app, for users who don't have them. Nothing outside of it
 * changes, and the app keeps them up to date, because they can't do that themselves there.
 */
export function createInstaller({ folder, onChange, onInstalled, load = fetch }: {
  folder: string
  onChange: (installs: Installs) => void
  onInstalled: (provider: Provider) => void
  load?: Load
}) {
  const list = join(folder, 'installed.json')
  const installed = ((): Partial<Record<Provider, string>> => {
    try {
      return z.partialRecord(providerSchema, version).parse(JSON.parse(readFileSync(list, 'utf8')))
    } catch {
      return {}
    }
  })()
  let installs: Installs = {}
  const running = new Map<Provider, AbortController>()

  const folderName = (provider: Provider, version: string) => `${provider}-${version}`

  /** Old versions may be in use until the app quits, so they go when it starts again. */
  const cleaned = (async () => {
    const kept = ['installed.json', ...providers.map((provider) => folderName(provider, installed[provider] ?? ''))]
    let names: string[] = []
    try {
      names = readdirSync(folder)
    } catch {}
    await Promise.all(names.filter((name) => !kept.includes(name)).map((name) => rm(join(folder, name), { recursive: true, force: true })))
  })().catch(() => {})

  const set = (provider: Provider, state: Installs[Provider]) => {
    installs = { ...installs, [provider]: state }
    onChange(installs)
  }

  async function fetchRelease(provider: Provider, release: Release, signal: AbortSignal, onReceive?: (received: number, size: number) => void) {
    const { program, isArchive } = sources[provider]
    await cleaned
    const response = await request(load, release.address, signal)
    const size = Number(response.headers.get('content-length'))
    if (!response.body || !size) throw new Error('Nothing to download')
    mkdirSync(folder, { recursive: true })
    const { bavail, bsize } = await statfs(folder)
    if (bavail * bsize < size * unpackedSize) {
      await response.body.cancel()
      throw new NoSpace()
    }
    const hash = createHash('sha256')
    let received = 0
    const partial = await mkdtemp(join(folder, 'partial-'))
    const archive = isArchive ? unpackTo(partial) : undefined
    try {
      await pipeline(
        Readable.fromWeb(response.body as ReadableStream),
        async function* (chunks: AsyncIterable<Buffer>) {
          for await (const chunk of chunks) {
            hash.update(chunk)
            onReceive?.((received += chunk.length), size)
            yield chunk
          }
        },
        createZstdDecompress(), archive?.input ?? createWriteStream(join(partial, program), { mode: 0o755 }), { signal },
      )
      await archive?.end
      // Nothing has run until here, and nothing will if this is not the expected file.
      if (hash.digest('hex') !== release.sha256) throw new Error('Unexpected content')
      const target = join(folder, folderName(provider, release.version))
      await rm(target, { recursive: true, force: true })
      await rename(partial, target)
      installed[provider] = release.version
      // At once, as the other program may be done at the same moment.
      writeFileSync(list, JSON.stringify(installed))
    } catch (error) {
      // It may still be writing into the folder.
      await archive?.end.catch(() => {})
      await rm(partial, { recursive: true, force: true })
      throw error
    }
  }

  /** One at a time for each program, whether the user has asked for it or it is an update. */
  async function run(provider: Provider, work: (signal: AbortSignal) => Promise<void>) {
    if (running.has(provider)) return
    const abort = new AbortController()
    running.set(provider, abort)
    try {
      await work(abort.signal)
    } finally {
      running.delete(provider)
    }
  }

  const update = (provider: Provider) => run(provider, async (signal) => {
    const release = await sources[provider].newest(load, signal)
    if (release.version === installed[provider]) return
    await fetchRelease(provider, release, signal)
    onInstalled(provider)
  }).catch((error: unknown) => log(`${toolNames[provider]} couldn’t be updated. ${errorText(error)}`))

  const updateAll = () => Promise.all(providers.filter((provider) => installed[provider]).map(update))
  const timer = setInterval(updateAll, day)
  void updateAll()

  return {
    get states() {
      return installs
    },

    /** The app's own copy of a program. */
    path(provider: Provider) {
      const version = installed[provider]
      return version && join(folder, folderName(provider, version), sources[provider].program)
    },

    install: (provider: Provider) => run(provider, async (signal) => {
      set(provider, { state: 'loading', received: 0 })
      let shownAt = 0
      try {
        await fetchRelease(provider, await sources[provider].newest(load, signal), signal, (received, size) => {
          if (Date.now() - shownAt < 100) return
          shownAt = Date.now()
          set(provider, { state: 'loading', received, size })
        })
        onInstalled(provider)
        set(provider, undefined)
      } catch (error) {
        if (!signal.aborted) log(`${toolNames[provider]} couldn’t be installed. ${errorText(error)}`)
        set(provider, signal.aborted ? undefined : { state: 'failed', isFull: error instanceof NoSpace })
      }
    }),

    cancel: (provider: Provider) => running.get(provider)?.abort(),

    close() {
      clearInterval(timer)
      running.forEach((abort) => abort.abort())
    },
  }
}
