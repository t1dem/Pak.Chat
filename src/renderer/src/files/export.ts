import { api } from '../api'
import { iconText } from '../text'

export type Table = { header: string[]; rows: string[][]; html: string }

export function readTable(element: HTMLTableElement): Table {
  const rows = [...element.rows].map((row) => [...row.cells].map(cellText))
  return { header: rows[0] ?? [], rows: rows.slice(1), html: element.outerHTML }
}

function cellText(cell: HTMLTableCellElement) {
  const copy = cell.cloneNode(true) as HTMLTableCellElement
  // A formula contains both its drawing and its source. Only the source is useful as text.
  for (const formula of copy.querySelectorAll('.katex')) {
    formula.replaceWith(formula.querySelector('annotation')?.textContent ?? formula.textContent ?? '')
  }
  for (const icon of copy.querySelectorAll<SVGElement>('[data-icon]')) icon.replaceWith(iconText(icon.dataset.icon ?? ''))
  for (const line of copy.querySelectorAll('br')) line.replaceWith('\n')
  return copy.textContent.trim()
}

export const toCsv = ({ header, rows }: Pick<Table, 'header' | 'rows'>) =>
  [header, ...rows]
    .map((row) => row.map((cell) => (/[",\n\r]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(','))
    .join('\r\n')

export function toMarkdown({ header, rows }: Pick<Table, 'header' | 'rows'>) {
  const line = (cells: string[]) => `| ${cells.map((cell) => cell.replaceAll('|', '\\|').replaceAll('\n', '<br>')).join(' | ')} |`
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n')
}

/** A number that a spreadsheet keeps exactly. Codes such as 007 and long ids stay text. */
export const toCell = (text: string) => (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(text) && text.length <= 15 ? Number(text) : text)

const save = (name: string, text: string) => api.saveFile(name, new TextEncoder().encode(text))

export const tableActions = {
  copy: ({ html, header, rows }: Table) =>
    navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([[header, ...rows].map((row) => row.join('\t')).join('\n')], { type: 'text/plain' }),
    })]),
  copyMarkdown: (table: Table) => navigator.clipboard.writeText(toMarkdown(table)),
  copyCsv: (table: Table) => navigator.clipboard.writeText(toCsv(table)),
  // Without the mark at the start Excel reads other alphabets as garbage.
  saveCsv: (table: Table) => save('Table.csv', `\uFEFF${toCsv(table)}`),
  saveMarkdown: (table: Table) => save('Table.md', `${toMarkdown(table)}\n`),
  async saveExcel({ header, rows }: Table) {
    const { utils, write } = await import('xlsx')
    const sheet = utils.aoa_to_sheet([header, ...rows.map((row) => row.map(toCell))])
    sheet['!cols'] = header.map((name, column) => ({
      wch: Math.min(60, Math.max(8, ...[name, ...rows.map((row) => row[column] ?? '')].map((cell) => cell.length + 2))),
    }))
    const book = utils.book_new()
    utils.book_append_sheet(book, sheet, 'Table')
    await api.saveFile('Table.xlsx', new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' })))
  },
}
