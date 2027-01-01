import type { FileRef } from '@shared/types'
import { X } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { api, imageAddress } from './api'
import { FileIcon } from './FileIcon'
import { extensionOf, type FileKind, kindOf } from './files/kinds'
import { type Draw, drawPdf, drawSlides, drawWord } from './files/pages'
import { readPages, readSlides } from './files/preview'
import { columnName, gridsFromText, readSheetGrids, type SheetView } from './files/sheets'
import { highlight, Markdown } from './Markdown'
import { cx, IconButton } from './ui/kit'

/** The desk that pages lie on. */
const desk = 'min-h-0 flex-1 overflow-auto bg-[light-dark(#e8e8ec,#141416)] p-5'
const plain = (text: string) => <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap select-text">{text}</p>

/** The document as its author sees it. `fallback` takes over when it can't be drawn. */
function Pages({ data, draw, fallback }: { data: Uint8Array<ArrayBuffer>; draw: Draw; fallback: ReactNode }) {
  const place = useRef<HTMLDivElement>(null)
  const [hasFailed, setFailed] = useState(false)
  useEffect(() => {
    const parent = place.current
    if (!parent) return
    const own = document.createElement('div')
    // Paper is white in the dark too, and its text must not take the color of the app.
    own.className = 'scheme-light text-black select-text'
    parent.append(own)
    let end: (() => void) | undefined
    let isClosed = false
    // Readers may take the data for themselves, so each one gets a copy.
    draw(data.slice(), own).then(
      (stop) => (isClosed ? stop() : (end = stop)),
      () => !isClosed && setFailed(true),
    )
    return () => {
      isClosed = true
      end?.()
      own.remove()
    }
  }, [data, draw])
  return hasFailed ? fallback : <div ref={place} className={desk} />
}

/** What the model got from a document, for files that were attached before the app kept originals. */
function Extract({ file, text }: { file: FileRef; text: string }) {
  const picture = (number: number) => {
    const name = file.images[number - 1]
    return name && <img key={name} alt="" src={imageAddress(file.id, name)} className="w-full" />
  }
  const sheets = (content: { number: string; body: ReactNode }[]) => (
    <div className={cx(desk, 'flex flex-col gap-4')}>
      {content.map(({ number, body }) => (
        <section key={number} className="mx-auto w-full max-w-[820px] shrink-0 overflow-hidden bg-white text-black shadow-float scheme-light">{body}</section>
      ))}
    </div>
  )
  switch (kindOf(file.name).view) {
    case 'pdf': return sheets(readPages(text).map(({ number, image, text: words }) => ({ number, body: image ? picture(image) : <div className="p-12">{plain(words)}</div> })))
    case 'slides':
      return sheets(readSlides(text).map(({ number, text: words, images }) => ({
        number, body: <div className="p-10 text-base select-text"><Markdown text={words} />{images.map(picture)}</div>,
      })))
    default: return sheets([{ number: '1', body: <div className="p-12 select-text"><Markdown text={text} /></div> }])
  }
}

const gridCell = 'border-r border-b border-line px-2 py-1'
const gridEdge = 'bg-raised text-center text-xs font-normal text-muted'

function Grid({ sheet: { rows, merges, total } }: { sheet: SheetView }) {
  const starts = new Map(merges.map((merge) => [`${merge.row}:${merge.column}`, merge]))
  const covered = new Set(merges.flatMap(({ row, column, rows: height, columns }) =>
    Array.from({ length: height * columns }, (_, index) => `${row + Math.floor(index / columns)}:${column + (index % columns)}`).slice(1)))
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-page select-text">
      <table className="border-separate border-spacing-0 text-[13px] whitespace-nowrap">
        <thead>
          <tr>
            <th className={cx(gridCell, gridEdge, 'sticky top-0 left-0 z-2')} />
            {rows[0]?.map((_, index) => <th key={index} className={cx(gridCell, gridEdge, 'sticky top-0 z-1 min-w-16')}>{columnName(index)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, row) => (
            <tr key={row}>
              <th className={cx(gridCell, gridEdge, 'sticky left-0 min-w-10 tabular-nums select-none')}>{row + 1}</th>
              {cells.map(({ text, isNumber }, column) => {
                if (covered.has(`${row}:${column}`)) return
                const merge = starts.get(`${row}:${column}`)
                return (
                  <td key={column} rowSpan={merge?.rows} colSpan={merge?.columns} title={text.length > 40 ? text : undefined} className={cx(gridCell, 'h-7 max-w-80 truncate', isNumber && 'text-right tabular-nums')}>
                    {text}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {total > rows.length && <p className="sticky left-0 w-fit px-3 py-2.5 text-xs text-muted">The first {rows.length.toLocaleString('en')} of {total.toLocaleString('en')} rows. The model gets all of them.</p>}
    </div>
  )
}

function Workbook({ sheets }: { sheets: SheetView[] }) {
  const [index, setIndex] = useState(0)
  const sheet = sheets[index]
  return (
    <>
      {sheet && <Grid key={index} sheet={sheet} />}
      {sheets.length > 1 && (
        <div role="tablist" className="flex shrink-0 gap-1 overflow-x-auto border-t border-line px-3 py-1.5 [scrollbar-width:none]">
          {sheets.map(({ name }, tab) => (
            <button key={tab} type="button" role="tab" aria-selected={tab === index} className={cx('h-7 shrink-0 rounded-lg px-3', tab === index ? 'bg-press font-medium' : 'text-muted hover:bg-hover hover:text-text')} onClick={() => setIndex(tab)}>
              {name}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

/** Coloring a longer text takes seconds. */
const coloredLimit = 200_000

function CodeView({ text, language }: { text: string; language: string }) {
  const html = useMemo(() => (text.length > coloredLimit ? undefined : highlight(text, language)), [text, language])
  const numbers = useMemo(() => text.replace(/\n$/, '').split('\n').map((_, index) => index + 1).join('\n'), [text])
  return (
    <div className="code flex min-h-0 flex-1 overflow-auto bg-page py-3 font-mono text-xs leading-5">
      <pre aria-hidden className="sticky left-0 h-fit min-w-12 bg-page pr-4 pl-3 text-right text-faint">{numbers}</pre>
      {html === undefined ? <pre className="pr-5 select-text">{text}</pre> : <pre className="pr-5 select-text" dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  )
}

const draws: Partial<Record<FileKind['view'], Draw>> = { pdf: drawPdf, word: drawWord, slides: drawSlides }

function Content({ file, text, original }: { file: FileRef; text: string; original?: Uint8Array<ArrayBuffer> }) {
  const { view } = kindOf(file.name)
  const [grids, setGrids] = useState<SheetView[]>()
  useEffect(() => {
    if (view !== 'sheets') return
    if (!original) return setGrids(gridsFromText(text))
    void readSheetGrids(original).then((sheets) => setGrids(sheets ?? gridsFromText(text)))
  }, [view, original, text])

  const draw = draws[view]
  if (draw || view === 'word') {
    const extract = <Extract file={file} text={text} />
    return draw && original ? <Pages data={original} draw={draw} fallback={extract} /> : extract
  }
  if (view === 'sheets') return grids && <Workbook sheets={grids} />
  if (view === 'code') return <CodeView text={text} language={extensionOf(file.name)} />
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-page px-6 py-5 select-text">
      <div className="mx-auto max-w-[680px]">{view === 'markdown' && text.length <= coloredLimit ? <Markdown text={text} /> : plain(text)}</div>
    </div>
  )
}

/** The model opens such a file itself. The user can at least play it here. */
function Player({ file }: { file: FileRef }) {
  const [hasFailed, setFailed] = useState(false)
  const { view } = kindOf(file.name)
  const source = { src: imageAddress(file.id, file.original ?? ''), controls: true, onError: () => setFailed(true) }
  if (view === 'video' && !hasFailed) return <video {...source} className="max-h-[calc(86vh-56px)] min-h-0 w-full bg-black" />
  if (view === 'audio' && !hasFailed) return <div className="p-5"><audio {...source} className="w-full" /></div>
  return <p className="px-5 py-10 text-center text-muted">There is no preview for this file. The model can still open it.</p>
}

const readSize = (size: number) => (size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`)

export function FilePreview({ file, onClose }: { file: FileRef; onClose: () => void }) {
  const [content, setContent] = useState<{ text: string; original?: Uint8Array<ArrayBuffer> }>()
  useEffect(() => {
    if (file.kind !== 'document') return
    void Promise.all([api.fileText(file), api.fileOriginal(file)])
      .then(([text, original]) => setContent({ text, original: original && new Uint8Array(original) }))
  }, [file])
  const isImage = file.kind === 'image'
  const { view, label } = kindOf(file.name)
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line pr-3 pl-4">
        {!isImage && <FileIcon name={file.name} size={34} />}
        <div className="min-w-0 flex-1 leading-tight">
          <h2 className="truncate font-medium">{file.name}</h2>
          {!isImage && <p className="mt-0.5 text-xs text-muted">{label} · {readSize(file.size)}</p>}
        </div>
        <IconButton icon={X} label="Close" onClick={onClose} />
      </header>
      {isImage ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <img alt="" src={imageAddress(file.id, file.images[0] ?? '')} className="max-h-[75vh] max-w-full object-contain" />
        </div>
      ) : file.kind === 'file' ? (
        <div className={cx('flex min-h-0 max-w-full flex-col', view === 'video' ? 'w-[980px]' : 'w-[520px]')}><Player file={file} /></div>
      ) : (
        <div className={cx('flex max-w-full flex-col', view === 'text' || view === 'markdown' || view === 'code' ? 'min-h-0 w-[760px]' : 'h-[calc(86vh-56px)] min-h-0 w-[980px]')}>
          {content && <Content file={file} {...content} />}
        </div>
      )}
    </>
  )
}
