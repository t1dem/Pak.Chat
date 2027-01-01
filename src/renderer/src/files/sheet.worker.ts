import { type CellObject, read, utils, type WorkSheet } from 'xlsx'
import type { SheetAnswer, SheetRequest, SheetView } from './sheets'

const dateNF = 'yyyy-mm-dd'
const rowLimit = 1000
const columnLimit = 100

/** A part of a sheet as a grid, with the cells where they really are. */
function readGrid(name: string, sheet: WorkSheet): SheetView {
  const cells: (CellObject | undefined)[][] = sheet['!data'] ?? []
  const range = utils.decode_range(sheet['!ref'] ?? 'A1')
  const width = Math.min(range.e.c + 1, columnLimit)
  const merges = (sheet['!merges'] ?? []).filter(({ s }) => s.r < rowLimit && s.c < width)
  return {
    name,
    total: range.e.r + 1,
    rows: Array.from({ length: Math.min(range.e.r + 1, rowLimit) }, (_, row) => Array.from({ length: width }, (_, column) => {
      const cell = cells[row]?.[column]
      return { text: cell ? utils.format_cell(cell, undefined, { dateNF }) : '', isNumber: cell?.t === 'n' || cell?.t === 'd' }
    })),
    merges: merges.map(({ s, e }) => ({ row: s.r, column: s.c, rows: Math.min(e.r, rowLimit - 1) - s.r + 1, columns: Math.min(e.c, width - 1) - s.c + 1 })),
  }
}

// Large workbooks take seconds to read, so it happens away from the interface.
addEventListener('message', ({ data: { data, wants } }: MessageEvent<SheetRequest>) => {
  const answer = (message: SheetAnswer) => postMessage(message)
  try {
    const book = read(data, { type: 'array', dense: true, cellDates: true, cellStyles: false, dateNF })
    const sheets = book.SheetNames.flatMap((name) => {
      const sheet = book.Sheets[name]
      return sheet ? [{ name, sheet }] : []
    })
    if (wants === 'grid') return answer({ sheets: sheets.map(({ name, sheet }) => readGrid(name, sheet)) })
    answer({
      text: sheets.flatMap(({ name, sheet }) => {
        const table = utils.sheet_to_csv(sheet, { blankrows: false, dateNF }).trim()
        return table ? [`## Sheet: ${name}\n\n${table}`] : []
      }).join('\n\n'),
    })
  } catch {
    answer({})
  }
})
