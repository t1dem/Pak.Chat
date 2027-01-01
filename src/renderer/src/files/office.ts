import { strFromU8, unzipSync } from 'fflate'

/** Far more than a real document needs. A tiny file that unpacks to gigabytes stops here. */
const unpackedLimit = 300 * 1024 * 1024

function unpack(data: Uint8Array, wanted: RegExp) {
  let total = 0
  return unzipSync(data, {
    filter({ name, originalSize }) {
      if (!wanted.test(name)) return false
      total += originalSize
      if (total > unpackedLimit) throw new Error('Too large')
      return true
    },
  })
}

const parse = (data: Uint8Array | undefined) => data && new DOMParser().parseFromString(strFromU8(data), 'application/xml')

// Prefixes of the XML names differ between programs, so only the local names count.
const all = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS('*', name)]
const inside = (node: Element, name: string) => {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) if (parent.localName === name) return true
  return false
}

const tableRow = (cells: string[]) => `| ${cells.map((cell) => cell.replace(/\s*\n\s*/g, ' ').replaceAll('|', '\\|').trim()).join(' | ')} |`

export function formatTable(rows: string[][]) {
  const [header, ...rest] = rows
  if (!header) return ''
  return [tableRow(header), tableRow(header.map(() => '---')), ...rest.map(tableRow)].join('\n')
}

/** Joins the text of a paragraph, whose line breaks and tabs are elements of their own. */
function readRuns(node: Element): string {
  let text = ''
  for (const child of node.children) {
    switch (child.localName) {
      case 't': text += child.textContent; break
      case 'tab': text += '\t'; break
      case 'br': case 'cr': text += '\n'; break
      // Deleted text in a tracked change, and the codes behind page numbers and links.
      case 'del': case 'delText': case 'instrText': case 'pPr': case 'rPr': break
      default: text += readRuns(child)
    }
  }
  return text
}

function readBody(body: Element): string[] {
  const blocks: string[] = []
  for (const child of body.children) {
    if (child.localName === 'p') {
      const level = /^Heading(\d)$/i.exec(all(child, 'pStyle')[0]?.getAttributeNS(child.namespaceURI, 'val') ?? '')?.[1]
      const isItem = all(child, 'numPr').length > 0
      const text = readRuns(child).trim()
      if (text) blocks.push(level ? `${'#'.repeat(Number(level))} ${text}` : isItem ? `- ${text}` : text)
    } else if (child.localName === 'tbl') {
      const rows = [...child.children].filter((row) => row.localName === 'tr')
      blocks.push(formatTable(rows.map((row) =>
        [...row.children].filter((cell) => cell.localName === 'tc').map((cell) => readBody(cell).join(' ')))))
    } else if (child.localName === 'sdt' || child.localName === 'sdtContent') {
      blocks.push(...readBody(child))
    }
  }
  return blocks
}

export function readDocx(data: Uint8Array) {
  const parts = unpack(data, /^word\/(document|footnotes|endnotes)\.xml$/)
  const main = parse(parts['word/document.xml'])
  const body = main && all(main, 'body')[0]
  if (!body) throw new Error('No document')
  const notes = ['footnotes', 'endnotes'].flatMap((name) => {
    const xml = parse(parts[`word/${name}.xml`])
    return xml ? all(xml, 'p').map((paragraph) => readRuns(paragraph).trim()).filter(Boolean) : []
  })
  return [...readBody(body), ...(notes.length ? ['Notes:', ...notes] : [])].join('\n\n')
}

export function readOdt(data: Uint8Array) {
  const xml = parse(unpack(data, /^content\.xml$/)['content.xml'])
  const body = xml && all(xml, 'text')[0]
  if (!body) throw new Error('No document')
  const text = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
    if (!(node instanceof Element)) return ''
    switch (node.localName) {
      case 's': return ' '.repeat(Number(node.getAttributeNS(node.namespaceURI, 'c') ?? 1))
      case 'tab': return '\t'
      case 'line-break': return '\n'
      default: return [...node.childNodes].map(text).join('')
    }
  }
  const read = (node: Element): string[] =>
    [...node.children].flatMap((child) => {
      switch (child.localName) {
        case 'h': return [`${'#'.repeat(Number(child.getAttributeNS(child.namespaceURI, 'outline-level') ?? 1))} ${text(child)}`]
        case 'p': return text(child).trim() ? [text(child)] : []
        case 'list-item': return [`- ${read(child).join(' ')}`]
        case 'table':
          return [formatTable(all(child, 'table-row').map((row) =>
            [...row.children].filter((cell) => cell.localName === 'table-cell').map((cell) => read(cell).join(' '))))]
        case 'tracked-changes': return []
        default: return read(child)
      }
    })
  return read(body).join('\n\n')
}

const resolve = (folder: string, target: string) => {
  const path = target.startsWith('/') ? target.slice(1) : `${folder}/${target}`
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.') parts.push(part)
  }
  return parts.join('/')
}

/** Text, tables and notes of every slide, with its pictures in the order they appear. */
export function readPptx(data: Uint8Array) {
  const parts = unpack(data, /^ppt\/(presentation\.xml|_rels\/|slides\/|notesSlides\/|media\/)/)
  const links = (path: string) => {
    const [, folder = '', name = ''] = /^(.*)\/([^/]+)$/.exec(path) ?? []
    const xml = parse(parts[`${folder}/_rels/${name}.rels`])
    return new Map((xml ? all(xml, 'Relationship') : []).map((item) => [
      item.getAttribute('Id') ?? '',
      { type: item.getAttribute('Type')?.split('/').at(-1), path: resolve(folder, item.getAttribute('Target') ?? '') },
    ]))
  }
  const paragraphs = (node: Element | Document) =>
    all(node, 'p').filter((item) => !inside(item, 'tbl')).map((item) => readRuns(item).trim()).filter(Boolean)
  const relation = (node: Element, name: string) =>
    [...node.attributes].find((item) => item.localName === name && item.namespaceURI?.includes('relationships'))?.value ?? ''

  const presentation = parse(parts['ppt/presentation.xml'])
  if (!presentation) throw new Error('No presentation')
  const slides = links('ppt/presentation.xml')
  const pictures: { slide: number; name: string; data: Uint8Array }[] = []
  const text = all(presentation, 'sldId').map((item, index) => {
    const path = slides.get(relation(item, 'id'))?.path ?? ''
    const slide = parse(parts[path])
    if (!slide) return ''
    const related = links(path)
    for (const blip of all(slide, 'blip')) {
      const name = related.get(relation(blip, 'embed'))?.path ?? ''
      const image = parts[name]
      if (image) pictures.push({ slide: index + 1, name, data: image })
    }
    const tables = all(slide, 'tbl').map((table) =>
      formatTable(all(table, 'tr').map((row) => all(row, 'tc').map((cell) => all(cell, 'p').map(readRuns).join(' ')))))
    const notes = parse(parts[[...related.values()].find((link) => link.type === 'notesSlide')?.path ?? ''])
    // The notes page repeats the slide number, which is not a note.
    const spoken = notes ? paragraphs(notes).filter((line) => !/^\d+$/.test(line)) : []
    return [`## Slide ${index + 1}`, ...paragraphs(slide), ...tables, ...(spoken.length ? [`Notes: ${spoken.join('\n')}`] : [])].join('\n\n')
  }).join('\n\n')
  return { text, pictures }
}
