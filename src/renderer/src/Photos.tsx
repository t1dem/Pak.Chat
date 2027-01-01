import { ChevronLeft, ChevronRight, ExternalLink, Image, X } from 'lucide-react'
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react'
import { photoAddress } from './api'
import { domain } from './Sources'
import { useStore } from './store'
import { photoKey } from './text'
import { cx, IconButton, Modal } from './ui/kit'

type PhotoInfo = { url: string; alt: string; caption: string }

/**
 * Loading a picture tells its site whatever stands in the address, and a web page can talk a model into writing
 * there what the user has said. So only the photos that the app has found itself load on their own.
 */
function useIsShown() {
  const found = useStore((state) => state.view?.photos)
  const asked = useStore((state) => state.shownPhotos)
  const keys = useMemo(() => new Set([...(found ?? []), ...asked].map(photoKey)), [found, asked])
  return (url: string) => keys.has(photoKey(url))
}

function ShowPhotos({ urls }: { urls: string[] }) {
  const sites = [...new Set(urls.map(domain))].join(', ')
  return (
    <button
      type="button"
      data-skip
      title={urls.join('\n')}
      className="my-1 inline-flex h-8 max-w-full items-center gap-2 rounded-lg bg-hover px-2.5 align-middle text-[13px] select-none hover:bg-press"
      onClick={(event) => {
        // The picture can be a link, which this click is not about.
        event.preventDefault()
        useStore.setState(({ shownPhotos }) => ({ shownPhotos: [...shownPhotos, ...urls] }))
      }}
    >
      <Image size={15} strokeWidth={1.8} className="shrink-0 text-muted" />
      <span className="truncate">Show {urls.length === 1 ? 'picture' : `${urls.length} pictures`} from {sites}</span>
    </button>
  )
}

/** A picture in the middle of a text. */
export function TextPhoto({ url, alt }: { url: string; alt: string }) {
  const isShown = useIsShown()
  if (!URL.canParse(url)) return
  return isShown(url) ? <Photo url={url} alt={alt} className="inline-block max-h-80 rounded-[10px]" /> : <ShowPhotos urls={[url]} />
}

/** Shows a picture from any site. One that can't be opened at all disappears. */
function Photo({ url, alt, onMissing, className, ...props }: { url: string; alt: string; onMissing?: () => void } & Omit<ComponentProps<'img'>, 'src'>) {
  const [attempt, setAttempt] = useState(0)
  if (attempt > 1) return
  return (
    <img
      {...props}
      alt={alt}
      src={attempt ? photoAddress(url) : url}
      loading="lazy"
      referrerPolicy="no-referrer"
      className={className}
      onError={() => {
        setAttempt(attempt + 1)
        if (attempt) onMissing?.()
      }}
    />
  )
}

/** Beside text there is room for one photo at a time, and across the column for three. */
const places: Record<string, string> = {
  left: '@md:float-left @md:clear-left @md:mr-5 @md:mb-3 @md:w-[44%]',
  right: '@md:float-right @md:clear-right @md:ml-5 @md:mb-3 @md:w-[44%]',
}
const gap = 8

type Size = { width: number; height: number }
/** Kept for the whole session, so an answer opened again has its final shape at once. */
const knownSizes = new Map<string, Size>()

export function Gallery({ photos, place }: { photos: PhotoInfo[]; place: string }) {
  const isShown = useIsShown()
  const real = photos.filter(({ url }) => URL.canParse(url))
  const hidden = real.filter(({ url }) => !isShown(url)).map(({ url }) => url)
  return (
    <>
      <Pictures photos={real.filter(({ url }) => isShown(url))} place={place} />
      {hidden.length > 0 && <ShowPhotos urls={hidden} />}
    </>
  )
}

function Pictures({ photos, place }: { photos: PhotoInfo[]; place: string }) {
  const [missing, setMissing] = useState<string[]>([])
  const [opened, setOpened] = useState<number>()
  const [edges, setEdges] = useState({ start: true, end: true })
  const [, setLoaded] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const shown = photos.filter(({ url }) => !missing.includes(url))
  const isBeside = place === 'left' || place === 'right'
  const isSingle = shown.length === 1
  const hasCaptions = shown.some(({ caption }) => caption)
  const perPage = isBeside ? 1 : Math.min(3, shown.length)
  const maxHeight = isBeside ? 320 : 420

  const readEdges = () => {
    const element = track.current
    if (element) setEdges({ start: element.scrollLeft < 2, end: element.scrollLeft + element.clientWidth > element.scrollWidth - 2 })
  }
  useEffect(() => {
    const observer = new ResizeObserver(readEdges)
    if (track.current) observer.observe(track.current)
    return () => observer.disconnect()
  }, [shown.length])
  const turn = (direction: number) => track.current?.scrollBy({ left: direction * (track.current.clientWidth + gap), behavior: 'smooth' })

  if (!shown.length) return
  const sizeOf = ({ url }: PhotoInfo) => knownSizes.get(url) ?? { width: 800, height: 600 }
  const ratioOf = (photo: PhotoInfo) => sizeOf(photo).width / sizeOf(photo).height
  const widthOf = (photo: PhotoInfo) => Math.min(maxHeight * ratioOf(photo), sizeOf(photo).width)
  // Nothing is cut off: photos of one page share a height, and each is as wide as its own shape asks for.
  const pages = Array.from({ length: Math.ceil(shown.length / perPage) }, (_, index) => shown.slice(index * perPage, (index + 1) * perPage))
  const rows = pages.map((page) => ({ page, ratio: page.reduce((sum, photo) => sum + ratioOf(photo), 0), gaps: (page.length - 1) * gap }))
  const first = rows[0]
  return (
    <div
      data-skip
      data-gallery
      className={cx('group/gallery relative my-[0.8em] select-none', places[place] ?? 'clear-both mx-auto', place === 'center' && isSingle && '@md:w-[64%]')}
      style={{
        // Small pictures are not blown up, and tall ones don't take the whole window.
        maxWidth: perPage === 1 ? Math.max(160, ...shown.map(widthOf)) : undefined,
      }}
    >
      <div
        ref={track}
        onScroll={readEdges}
        className="grid snap-x snap-mandatory auto-cols-[100%] grid-flow-col overflow-x-auto [scrollbar-width:none]"
        style={{ gap }}
      >
        {rows.map(({ page, ratio, gaps }, pageIndex) => (
          <div key={page[0]?.url} className="snap-start">
            <div
              className="mx-auto flex"
              // No page is taller than the first one, so turning never moves the text below.
              style={{ gap, maxWidth: `min(${maxHeight * ratio + gaps}px, calc((100% - ${first?.gaps ?? 0}px) * ${ratio / (first?.ratio ?? ratio)} + ${gaps}px))` }}
            >
              {page.map((photo, index) => (
                <figure key={photo.url} className="min-w-0" style={{ flex: `${ratioOf(photo) * 100} 1 0` }}>
                  <button
                    type="button"
                    aria-label={photo.alt || `Photo ${pageIndex * perPage + index + 1}`}
                    className="block w-full overflow-hidden rounded-xl bg-hover focus-visible:-outline-offset-2"
                    style={{ aspectRatio: ratioOf(photo) }}
                    onClick={() => setOpened(pageIndex * perPage + index)}
                  >
                    <Photo
                      url={photo.url}
                      alt={photo.alt}
                      className="size-full rounded-none!"
                      onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => {
                        if (!width || !height || knownSizes.has(photo.url)) return
                        knownSizes.set(photo.url, { width, height })
                        setLoaded((count) => count + 1)
                      }}
                      onMissing={() => setMissing((urls) => [...urls, photo.url])}
                    />
                  </button>
                  {photo.caption && <figcaption className={cx('mt-1.5 text-xs leading-snug text-muted', !isSingle && 'truncate')}>{photo.caption}</figcaption>}
                </figure>
              ))}
            </div>
          </div>
        ))}
      </div>
      {!edges.start && <Turn side="left" perPage={perPage} hasCaptions={hasCaptions} onClick={() => turn(-1)} />}
      {!edges.end && <Turn side="right" perPage={perPage} hasCaptions={hasCaptions} onClick={() => turn(1)} />}
      <Viewer photos={shown} index={opened} onChange={setOpened} />
    </div>
  )
}

/** Sits in the middle of the pictures, without the line that captions take below them. */
function Turn({ side, perPage, hasCaptions, onClick }: { side: 'left' | 'right'; perPage: number; hasCaptions?: boolean; onClick: () => void }) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      aria-label={side === 'left' ? 'Previous photos' : 'Next photos'}
      className={cx('glass absolute grid -translate-y-1/2 place-items-center rounded-full text-text', hasCaptions ? 'top-[calc(50%-12px)]' : 'top-1/2', perPage === 1 ? 'size-7' : 'size-8', side === 'left' ? 'left-2' : 'right-2')}
      onClick={onClick}
    >
      <Icon size={17} strokeWidth={2.2} />
    </button>
  )
}

/** One photo in full, with the others an arrow key away. */
function Viewer({ photos, index, onChange }: { photos: PhotoInfo[]; index?: number; onChange: (index?: number) => void }) {
  const photo = index === undefined ? undefined : photos[index]
  const close = () => onChange(undefined)
  const move = (step: number) => {
    if (index !== undefined) onChange((index + step + photos.length) % photos.length)
  }
  useEffect(() => {
    if (index === undefined) return
    const press = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') move(-1)
      if (event.key === 'ArrowRight') move(1)
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  })
  return (
    <Modal isOpen={photo !== undefined} onClose={close} label={photo?.alt || 'Photo'} className="flex flex-col">
      {photo && (
        <>
          <header className="flex h-12 shrink-0 items-center gap-1 pr-3 pl-5">
            <h2 className="min-w-0 flex-1 truncate font-medium">{photo.caption}</h2>
            {photos.length > 1 && <span className="px-2 text-xs text-muted tabular-nums">{(index ?? 0) + 1} / {photos.length}</span>}
            <IconButton icon={ExternalLink} label="Open in browser" onClick={() => open(photo.url)} />
            <IconButton icon={X} label="Close" onClick={close} />
          </header>
          <div className="relative grid min-h-60 min-w-80 flex-1 place-items-center overflow-hidden">
            <Photo key={photo.url} url={photo.url} alt={photo.alt} className="max-h-[calc(100vh-7rem)] max-w-full object-contain" />
            {photos.length > 1 && (
              <>
                <Turn side="left" perPage={3} onClick={() => move(-1)} />
                <Turn side="right" perPage={3} onClick={() => move(1)} />
              </>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
