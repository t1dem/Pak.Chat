import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import type { Installs, Provider } from '@shared/types'
import { expect, test, vi } from 'vitest'

vi.mock('../src/main/platform', () => ({ platform: { toolFile: (name: string) => name, codexTarget: 'here' } }))
const { createInstaller } = await import('../src/main/installer')

const sign = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const program = (text: string) => zstdCompressSync(Buffer.from(text))

function codexPackage() {
  const folder = mkdtempSync(join(tmpdir(), 'pak-chat-'))
  mkdirSync(join(folder, 'bin'))
  writeFileSync(join(folder, 'bin/codex'), 'codex', { mode: 0o755 })
  return zstdCompressSync(execFileSync('tar', ['-cf', '-', '-C', folder, 'bin']))
}

/** The servers of both providers, with these versions. */
function setup() {
  const folder = join(mkdtempSync(join(tmpdir(), 'pak-chat-')), 'tools')
  const server = { claude: '1.0.0', checksum: undefined as string | undefined, isOnline: true }
  const codex = codexPackage()
  const load = vi.fn(async (address: string, options?: RequestInit) => {
    options?.signal?.throwIfAborted()
    if (!server.isOnline) throw new Error('offline')
    const send = (data: Uint8Array) => new Response(data as Uint8Array<ArrayBuffer>, { headers: { 'content-length': String(data.length) } })
    if (address.endsWith('/stable')) return new Response(`${server.claude}\n`)
    if (address.endsWith('manifest.zst.json')) {
      const checksum = server.checksum ?? sign(program(`claude ${server.claude}`))
      return Response.json({ platforms: { [`${process.platform}-${process.arch}`]: { checksum } } })
    }
    if (address.endsWith('claude.zst')) return send(program(`claude ${server.claude}`))
    if (address.endsWith('channels/latest')) {
      return Response.json({
        tag_name: 'rust-v2.0.0',
        assets: [{ name: 'codex-package-here.tar.zst', digest: `sha256:${sign(codex)}`, browser_download_url: 'https://example.com/codex.tar.zst' }],
      })
    }
    return send(codex)
  })
  const seen: Installs[] = []
  const installed: Provider[] = []
  const open = () => createInstaller({ folder, onChange: (installs) => seen.push(installs), onInstalled: (provider) => installed.push(provider), load: load as unknown as typeof fetch })
  return { folder, server, load, seen, installed, open }
}
const read = (path: string | undefined) => path && readFileSync(path, 'utf8')

test('both programs are installed, and found again when the app starts', async () => {
  const { open, installed, seen } = setup()
  const installer = open()
  expect(installer.path('claude')).toBeUndefined()
  await Promise.all([installer.install('claude'), installer.install('chatgpt')])
  expect(installed.toSorted()).toEqual(['chatgpt', 'claude'])
  expect(seen.at(-1)).toEqual({})
  const next = open()
  expect(read(next.path('claude'))).toBe('claude 1.0.0')
  expect(execFileSync('test', ['-x', next.path('claude') ?? ''])).toBeDefined()
  expect(read(next.path('chatgpt'))).toBe('codex')
})

test('a file with another checksum, a lost connection and a cancelled download leave nothing behind', async () => {
  const { open, server, folder, seen, installed } = setup()
  const installer = open()
  server.checksum = 'f'.repeat(64)
  await installer.install('claude')
  expect(seen.at(-1)?.claude).toEqual({ state: 'failed', isFull: false })
  server.checksum = undefined
  server.isOnline = false
  await installer.install('claude')
  expect(seen.at(-1)?.claude?.state).toBe('failed')
  server.isOnline = true
  const install = installer.install('chatgpt')
  installer.cancel('chatgpt')
  await install
  expect(seen.at(-1)?.chatgpt).toBeUndefined()
  expect(installed).toEqual([])
  expect(installer.path('claude')).toBeUndefined()
  expect(existsSync(folder) ? readdirSync(folder) : []).toEqual([])
})

test('only what the app has installed is updated, and the old version stays until the next start', async () => {
  const { open, server, folder, installed, load } = setup()
  open()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(load).not.toHaveBeenCalled()

  await open().install('claude')
  server.claude = '1.1.0'
  const updated = open()
  await vi.waitFor(() => expect(installed).toEqual(['claude', 'claude']))
  expect(read(updated.path('claude'))).toBe('claude 1.1.0')
  expect(readdirSync(folder)).toContain('claude-1.0.0')
  open()
  await vi.waitFor(() => expect(readdirSync(folder).toSorted()).toEqual(['claude-1.1.0', 'installed.json']))
})
