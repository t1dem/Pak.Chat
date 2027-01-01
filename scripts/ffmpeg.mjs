// Builds the ffmpeg that comes with the app, so a model can look into a video or a sound on any computer. The systems
// have nothing that works in its place: what macOS offers is closed to the commands of Codex.
// It reads every format and writes only pictures and plain sound, which is all a model can use. It has no network.
//   node scripts/ffmpeg.mjs     (needs Xcode's command line tools, meson and ninja; takes about two minutes)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const sources = {
  ffmpeg: {
    url: 'https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz',
    sha256: '1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433',
  },
  /** AV1, which most videos from YouTube use. The reader of ffmpeg itself needs a recent graphics chip. */
  dav1d: {
    url: 'https://downloads.videolan.org/pub/videolan/dav1d/1.6.0/dav1d-1.6.0.tar.xz',
    sha256: 'bf6e056c1260cd0de03bacc41a49c738809750c7c3544ec2629070dc512562b7',
  },
}
/** The oldest macOS that Electron runs on. */
const oldest = '13.0'

const target = fileURLToPath(new URL(`../programs/${process.platform}-${process.arch}`, import.meta.url))
if (process.platform !== 'darwin') throw new Error(`There is no recipe for ${process.platform} yet.`)
if (existsSync(join(target, 'ffmpeg'))) {
  console.log(`${target} is already there. Delete it to build again.`)
  process.exit()
}

const folder = mkdtempSync(join(tmpdir(), 'pak-chat-ffmpeg-'))
const env = { ...process.env, MACOSX_DEPLOYMENT_TARGET: oldest, PKG_CONFIG_PATH: join(folder, 'lib/pkgconfig'), PKG_CONFIG_LIBDIR: join(folder, 'lib/pkgconfig') }
const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] })

async function unpack({ url, sha256 }) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: status ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error(`${url} is not the expected file.`)
  const name = url.split('/').pop()
  writeFileSync(join(folder, name), data)
  run(folder, 'tar', '-xf', name)
  return join(folder, name.replace('.tar.xz', ''))
}

try {
  const [ffmpeg, dav1d] = await Promise.all([unpack(sources.ffmpeg), unpack(sources.dav1d)])

  run(dav1d, 'meson', 'setup', 'build', '--buildtype=release', '--default-library=static', `--prefix=${folder}`, '--libdir=lib', '-Denable_tools=false', '-Denable_tests=false')
  run(dav1d, 'ninja', '-C', 'build', 'install')

  run(ffmpeg, './configure',
    '--disable-autodetect', '--disable-network', '--disable-doc', '--disable-debug', '--disable-ffplay', '--extra-cflags=-w', '--enable-zlib',
    '--enable-libdav1d', '--pkg-config-flags=--static',
    '--disable-encoders', '--enable-encoder=png,mjpeg,pcm_s16le,pcm_f32le,rawvideo,wrapped_avframe',
    '--disable-muxers', '--enable-muxer=image2,image2pipe,wav,segment,null,rawvideo,pcm_s16le,pcm_f32le',
    '--disable-devices', '--enable-indev=lavfi')
  run(ffmpeg, 'make', `-j${availableParallelism()}`, 'ffmpeg', 'ffprobe')

  mkdirSync(target, { recursive: true })
  for (const program of ['ffprobe', 'ffmpeg']) copyFileSync(join(ffmpeg, program), join(target, program))
  copyFileSync(join(ffmpeg, 'COPYING.LGPLv2.1'), join(target, 'LICENSE.ffmpeg.txt'))
  copyFileSync(join(dav1d, 'COPYING'), join(target, 'LICENSE.dav1d.txt'))
  console.log(target)
} finally {
  rmSync(folder, { recursive: true, force: true })
}
