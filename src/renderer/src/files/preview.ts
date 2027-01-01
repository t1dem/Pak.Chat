export function parseCsv(text: string, separator = ',') {
  const rows: string[][] = [[]]
  let cell = ''
  let isQuoted = false
  const endCell = () => {
    rows.at(-1)?.push(cell)
    cell = ''
  }
  for (let index = 0; index < text.length; index++) {
    const letter = text[index]
    if (isQuoted) {
      if (letter !== '"') cell += letter
      else if (text[index + 1] === '"') cell += text[++index]
      else isQuoted = false
    } else if (letter === '"' && !cell) isQuoted = true
    else if (letter === separator) endCell()
    else if (letter === '\n') {
      endCell()
      rows.push([])
    } else if (letter !== '\r') cell += letter
  }
  endCell()
  return rows.filter((row) => row.some(Boolean))
}

/** European programs save a CSV with semicolons, because the comma is in their numbers. */
function separatorOf(text: string) {
  const line = text.slice(0, text.indexOf('\n') >>> 0)
  return ['\t', ';', ','].toSorted((a, b) => line.split(b).length - line.split(a).length)[0]
}

/** A workbook is stored as its sheets in CSV, each below its name. A CSV file is a single sheet without one. */
export function readSheets(text: string) {
  const [, ...pieces] = text.split(/^## Sheet: (.*)\n\n/m)
  if (!pieces.length) return [{ name: '', rows: parseCsv(text, separatorOf(text)) }]
  return pieces.flatMap((name, index) => (index % 2 ? [] : [{ name, rows: parseCsv(pieces[index + 1] ?? '') }]))
}

/** Pages of a PDF. `image` is the number of the picture that shows the page. */
export function readPages(text: string) {
  const [, ...pieces] = text.split(/^\[Page (\d+)(?:, shown in image (\d+))?\]$/m)
  return pieces.flatMap((number, index) =>
    (index % 3 ? [] : [{ number, image: pieces[index + 1] ? Number(pieces[index + 1]) : undefined, text: pieces[index + 2]?.trim() ?? '' }]))
}

/** Slides of a presentation with the numbers of their pictures. */
export function readSlides(text: string) {
  const places = [...text.matchAll(/^\[Image (\d+) is on slide (\d+)\]$/gm)]
  const [, ...pieces] = text.replace(/^\[Image \d+ is on slide \d+\]$\n?/gm, '').split(/^## Slide (\d+)$/m)
  return pieces.flatMap((number, index) =>
    (index % 2 ? [] : [{ number, text: pieces[index + 1]?.trim() ?? '', images: places.filter(([, , slide]) => slide === number).map(([, image]) => Number(image)) }]))
}
