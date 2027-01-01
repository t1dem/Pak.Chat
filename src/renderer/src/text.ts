import { marked } from 'marked'

/** Code, which stays as it is, and the formula notations that models use. */
const tokens = new RegExp(
  [
    String.raw`^[\t >]*(\`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[\t >]*\1[\`~]*[\t ]*$|$(?![\s\S]))`,
    String.raw`(\`+)[^\`\n]*\2`,
    String.raw`\\[\\$]`,
    String.raw`\\\[([\s\S]*?)\\\]`,
    String.raw`\$\$([\s\S]*?)\$\$`,
    String.raw`\\\(([^\n]*?)\\\)`,
    String.raw`(?<![\w$])\$(?![\s$])((?:\\.|[^$\n\\])+?)(?<!\s)\$(?![\d$])`,
  ].join('|'),
  'gm',
)

/** Writes every formula as `$$`, the only notation the Markdown parser is asked to read. */
export function normalizeMath(source: string) {
  if (!/[$\\]/.test(source)) return source
  return source.replace(tokens, (raw: string, ...rest: unknown[]) => {
    const [, , bracket, dollars, paren, dollar, offset] = rest
    const display = bracket ?? dollars
    const formula = display ?? paren ?? dollar
    if (typeof formula !== 'string' || typeof offset !== 'number') return raw
    // A line that looks like a list would end the formula.
    const body = formula.replace(/\s*\n[\t >]*/g, ' ').trim().replace(/^(?=[-+=#>*\d])/, '{}')
    if (!body) return raw
    if (display === undefined) return `$$${body}$$`
    const prefix = source.slice(source.lastIndexOf('\n', offset - 1) + 1, offset)
    const next = source[offset + raw.length]
    if (!/^[\t >]*$/.test(prefix) || (next !== undefined && next !== '\n')) return `$$\\displaystyle ${body}$$`
    return `$$\n${prefix}${body}\n${prefix}$$`
  })
}

/** One or more Markdown pictures and nothing else. */
const onlyPhotos = /^\s*(?:!\[[^\]\n]*\]\([^()\s]+(?:\s+"[^"\n]*")?\)\s*)+$/
const placeOf = (text: string) => readPhotoTitle(/"([^"\n]*)"\)\s*$/.exec(text)?.[1] ?? '').place

/** The title of a picture says where it stands, what is written below it, or both: "right | The old harbor". */
export function readPhotoTitle(title: string) {
  const [, place = '', caption = ''] = /^(left|right|center)(?:\s*\|\s*(.*))?$/.exec(title.trim()) ?? [title, '', title.trim()]
  return { place, caption }
}

/** The same for an address as it was found and as Markdown hands it over, with a few more characters escaped. */
export const photoKey = (address: string) =>
  (URL.parse(address)?.href ?? address).replace(/["<>[\\\]^`{|}]/g, encodeURIComponent).replace(/%(?![0-9a-z]{2})/gi, '%25')

/** An icon in the text, such as `:icon-rocket:`. */
const iconPattern = /:icon-([a-z0-9-]+):/
/** The text around the icons, and their names. */
export const splitIcons = (text: string) =>
  text.split(iconPattern).map((piece, index) => (index % 2 ? { name: piece } : piece)).filter((piece) => piece !== '')
/** What a copy has in place of an icon. Only a yes or no can be all that a table cell says. */
export const iconText = (name: string) => (/(^|-)check(-|$)/.test(name) ? '✓' : /(^|-)x(-|$)/.test(name) ? '✗' : '')
export const removeIcons = (text: string) =>
  text.replace(/:icon-([a-z0-9-]+):([ \t]?)/g, (_, name: string, space: string) => (iconText(name) ? iconText(name) + space : ''))

/** In a frame as high as its content, a part of the frame's height would grow forever. Takes a window 600 px high instead. */
export const fixHeights = (html: string) => html.replace(/(?<![\w.#-])(\d*\.?\d+)[dsl]?vh\b/g, (_, part: string) => `${Number(part) * 6}px`)

/**
 * Leaves out what makes no sense until it is complete: an icon, a link, a visual, and a gallery, which would change
 * its shape with every photo.
 */
export function hideUnfinished(source: string) {
  const shown = source.replace(/(?:^|\n)```(?:v[a-z]*$|visual[^\n]*\n(?![\s\S]*\n```)[\s\S]*$)/, '').replace(/:(?:i|ic|ico|icon|icon-[a-z0-9-]*)$/, '')
  const isInCode = (shown.match(/^[\t >]*```/gm)?.length ?? 0) % 2 === 1
  const text = isInCode ? shown : shown.replace(/(?<!!)\[(?:[^\]\n]*\]?|[^\]\n]*\]\([^)\n]*)$/, '')
  const lines = text.split('\n')
  let end = lines.length
  while (end && (!lines[end - 1]?.trim() || /^\s*!(\[|$)/.test(lines[end - 1] ?? ''))) end--
  const isPhoto = lines.slice(end).some((line) => line.trim())
  return (isPhoto ? lines.slice(0, end).join('\n') : text).replace(/!\[[^\]\n]*(\]?|\]\([^)\n]*)$/, '')
}

/** Cuts an answer into pieces that can be rendered on their own, so new text leaves the old pieces alone. */
export function splitBlocks(source: string) {
  const text = normalizeMath(source)
  // Link definitions and footnotes work across the whole text.
  if (/^ {0,3}\[[^\]]+\]:/m.test(text)) return [text]
  const blocks: string[] = []
  let isOpen = false
  for (const token of marked.lexer(text)) {
    if (token.type === 'space' && !isOpen) continue
    const last = blocks.at(-1)
    if (isOpen) blocks[blocks.length - 1] += token.raw
    // Models also leave empty lines between the photos of one gallery.
    else if (last && onlyPhotos.test(token.raw) && onlyPhotos.test(last) && placeOf(last) === placeOf(token.raw)) {
      blocks[blocks.length - 1] = `${last.trimEnd()}\n${token.raw}`
    }
    else blocks.push(token.raw)
    // An HTML element may go on over several blocks, and only the browser knows where it ends.
    if (token.type === 'html') isOpen = true
  }
  return blocks
}

/** Splits a sent message into its text and the lines quoted with ">". */
export function splitQuotes(text: string) {
  const pieces: { isQuote: boolean; lines: string[] }[] = []
  for (const line of text.split('\n')) {
    const isQuote = line.startsWith('> ') || line === '>'
    const last = pieces.at(-1)
    const content = isQuote ? line.slice(2) : line
    if (last?.isQuote === isQuote) last.lines.push(content)
    else pieces.push({ isQuote, lines: [content] })
  }
  return pieces
    .map(({ isQuote, lines }) => ({ isQuote, text: lines.join('\n').replace(/^\n+|\n+$/g, '') }))
    .filter((piece) => piece.text)
}

/** The short name of the site, such as "moyo", when a link is called like the site it leads to and so only names a source. */
export function readSource(text: string, url: string) {
  const name = text.trim().toLowerCase().replace(/^www\./, '').replaceAll(' ', '')
  const host = URL.parse(url)?.hostname.replace(/^www\./, '')
  if (!name || !host || !`.${host}.`.includes(`.${name}.`)) return
  return name.replace(/(\.(com|co|org|net|gov|edu))?\.[a-z]+$/, '').split('.').at(-1)
}
