// Writes the list of language packs of TinyASR, Telegram's speech recognition (Apache-2.0). The packs are pinned to
// one revision with their checksums, so an update is always a change here. The program that reads them is
// src/renderer/src/speech/tinyasr.wasm, a copy of web/tinyasr-relaxed.wasm from github.com/dkaraush/tinyasr
// (commit 82df8aa). Update both together:
//   node scripts/speech-packs.mjs
import { writeFileSync } from 'node:fs'

const repository = 'TelegramMessenger/TinyASR'
/** What the copied program answers to `tinyasr_version()`. It can't read newer packs. */
const version = 10

const json = async (path) => (await fetch(`https://huggingface.co/${path}`)).json()
const { sha: revision } = await json(`api/models/${repository}`)
const [entries, files] = await Promise.all([json(`${repository}/resolve/${revision}/models.json`), json(`api/models/${repository}/tree/${revision}/models`)])

const describe = ({ languages, model }) => {
  const name = model.split('/').pop()
  const file = files.find(({ path }) => path === `models/${name}`)
  return { id: name.split('.')[0], name, languages, size: file.size, sha256: file.lfs.oid }
}
const usable = entries.filter((entry) => entry.version <= version).map(describe)
const helpers = ['silero_vad', 'tinylid']
writeFileSync(new URL('../src/shared/speech-packs.json', import.meta.url), `${JSON.stringify({
  address: `https://huggingface.co/${repository}/resolve/${revision}/models/`,
  helpers: usable.filter(({ id }) => helpers.includes(id)).map(({ languages, ...file }) => file),
  packs: usable.filter(({ id }) => ![...helpers, 'tinypar'].includes(id)),
}, null, 1)}\n`)
console.log(`${usable.length} files at ${revision}`)
