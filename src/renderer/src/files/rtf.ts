/** Groups that hold settings, pictures or metadata instead of text. */
const skipped = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr',
  'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'themedata', 'datastore', 'xmlnstbl', 'fldinst', 'latentstyles', 'expandedcolortbl',
])
const characters: Record<string, string> = {
  par: '\n', line: '\n', sect: '\n\n', page: '\n\n', row: '\n', cell: '\t', tab: '\t', emdash: '—', endash: '–', bullet: '•',
  lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', '~': '\u00a0', _: '-',
  // macOS ends paragraphs with a backslash and a line break.
  '\n': '\n', '\r': '\n',
}

/** Reads the plain text of a Rich Text document. */
export function readRtf(source: string) {
  if (!source.startsWith('{\\rtf')) throw new Error('Not RTF')
  const codepage = /\\ansicpg(\d+)/.exec(source)?.[1] ?? '1252'
  let decoder: TextDecoder
  try {
    decoder = new TextDecoder(codepage === '65001' ? 'utf-8' : `windows-${codepage}`)
  } catch {
    decoder = new TextDecoder('windows-1252')
  }
  const tokens = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z'])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi
  type Group = { isHidden: boolean; fallback: number }
  const groups: Group[] = []
  let group: Group = { isHidden: false, fallback: 1 }
  let bytes: number[] = []
  /** Stand-ins after a Unicode character, for programs that can't read it. */
  let ignored = 0
  let text = ''

  const flush = () => {
    if (bytes.length) text += decoder.decode(new Uint8Array(bytes))
    bytes = []
  }
  for (const [, word, number, hex, symbol, brace, plain] of source.matchAll(tokens)) {
    if (hex) {
      if (ignored) ignored--
      else if (!group.isHidden) bytes.push(Number.parseInt(hex, 16))
      continue
    }
    flush()
    if (brace === '{') {
      groups.push(group)
      group = { ...group }
      ignored = 0
    } else if (brace === '}') {
      group = groups.pop() ?? group
      ignored = 0
    } else if (symbol === '*' || (word && skipped.has(word))) {
      group.isHidden = true
    } else if (word === 'uc') {
      group.fallback = Number(number ?? 1)
    } else if (word === 'u' && number) {
      if (!group.isHidden) text += String.fromCharCode((Number(number) + 0x10000) % 0x10000)
      ignored = group.fallback
    } else if (group.isHidden) {
      continue
    } else if (word || symbol) {
      const key = word ?? symbol ?? ''
      text += characters[key] ?? (symbol && '\\{}'.includes(symbol) ? symbol : '')
    } else if (plain) {
      text += plain.slice(ignored)
      ignored = Math.max(0, ignored - plain.length)
    }
  }
  flush()
  return text.replace(/\n{3,}/g, '\n\n').trim()
}
