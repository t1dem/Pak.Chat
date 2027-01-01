// Writes the icons of file types, which belong to the vscode-icons project (MIT). Run it after changing the list:
//   node scripts/file-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const set = JSON.parse(readFileSync(new URL('../node_modules/@iconify-json/vscode-icons/icons.json', import.meta.url), 'utf8'))

/** The name of an icon and the extensions it stands for. */
const list = `
  word docx doc / excel xlsx xlsm xlsb xls / powerpoint pptx ppt / pdf2 pdf / libreoffice-writer odt rtf / libreoffice-calc ods csv tsv
  text txt / log log / markdown md / json json jsonc / yaml yml yaml / light-toml toml / light-ini ini conf / dotenv env / xml xml / svg svg
  js js mjs cjs / typescript ts mts cts / reactjs jsx / reactts tsx / html html htm / css css / scss scss / less less / vue vue / svelte svelte
  python py / ruby rb / php php / go go / light-rust rs / java java / kotlin kt kts / swift swift / c c h / cpp cc cpp hpp / csharp cs / objectivec m / objectivecpp mm
  shell sh bash zsh fish / powershell ps1 / bat bat / sql sql / lua lua / perl pl / r r / dartlang dart / scala scala / elixir ex exs / haskell hs
  clojure clj / graphql graphql / protobuf proto / terraform tf / gradle gradle / docker dockerfile
  zip zip rar 7z tar gz tgz bz2 xz jar iso dmg / audio mp3 wav m4a aac ogg oga opus flac aiff aif / video mp4 m4v mov webm mkv avi wmv mpg mpeg 3gp
`.split(/[/\n]/).map((line) => line.trim().split(/\s+/)).filter(([name]) => name)

const icons = {}
for (const [name, ...extensions] of list) {
  const id = `file-type-${name}`
  const icon = set.icons[id] ?? set.icons[set.aliases?.[id]?.parent]
  if (!icon) throw new Error(`No icon ${name}`)
  // The brown of this one disappears on a dark background.
  const body = name === 'markdown' ? icon.body.replaceAll('#755838', '#4a90d9') : icon.body
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${icon.width ?? set.width} ${icon.height ?? set.height}">${body}</svg>`
  for (const extension of extensions) icons[extension] = name
  icons[`/${name}`] = svg
}
writeFileSync(new URL('../src/renderer/src/files/file-icons.json', import.meta.url), `${JSON.stringify(icons)}\n`)
console.log(`${list.length} icons`)
