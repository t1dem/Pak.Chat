import { readSheets } from './preview'

export type Cell = { text: string; isNumber: boolean }
export type SheetView = {
  name: string
  rows: Cell[][]
  /** How many rows the sheet really has. */
  total: number
  merges: { row: number; column: number; rows: number; columns: number }[]
}

export type SheetRequest = { data: Uint8Array; wants: 'text' | 'grid' }
export type SheetAnswer = { text?: string; sheets?: SheetView[] }

const ask = (request: SheetRequest) =>
  new Promise<SheetAnswer>((resolve) => {
    const worker = new Worker(new URL('./sheet.worker.ts', import.meta.url), { type: 'module' })
    const finish = (answer: SheetAnswer) => {
      worker.terminate()
      resolve(answer)
    }
    worker.onmessage = ({ data }: MessageEvent<SheetAnswer>) => finish(data)
    worker.onerror = () => finish({})
    worker.postMessage(request)
  })

/** The text of a workbook for the model. */
export async function readSheetText(data: Uint8Array) {
  const { text } = await ask({ data, wants: 'text' })
  if (text === undefined) throw new Error('Unreadable')
  return text
}

export const readSheetGrids = async (data: Uint8Array) => (await ask({ data, wants: 'grid' })).sheets

/** The same from the stored text, for a CSV file and for workbooks without their original. */
export const gridsFromText = (text: string): SheetView[] =>
  readSheets(text).map(({ name, rows }) => {
    const width = Math.max(0, ...rows.map((row) => row.length))
    return {
      name,
      total: rows.length,
      rows: rows.slice(0, 1000).map((row) => Array.from({ length: width }, (_, index) => ({ text: row[index] ?? '', isNumber: /^-?[\d\s]+([.,]\d+)?%?$/.test(row[index] ?? '') }))),
      merges: [],
    }
  })

/** A, B … Z, AA */
export const columnName = (index: number): string => (index < 26 ? '' : columnName(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26))
