import { setTimeout as pause } from 'node:timers/promises'
import { z } from 'zod'
import { readJson } from '../web'

export type Photo = { url: string; title: string; size?: string }

/** A hidden browser. It sees pages the way the user would, and only it knows which pictures really open. */
export type PhotoBrowser = {
  /** Every picture of a page that is big enough to show. */
  list: (page: string) => Promise<Photo[]>
  /** Leaves out the pictures that don't open, and draws the others on one numbered sheet for the model. */
  check: (photos: Photo[]) => Promise<{ photos: Photo[]; sheet?: string }>
}

/** Markdown would end the address at a bracket. */
const safe = (url: string) => url.replaceAll('(', '%28').replaceAll(')', '%29')

const commonsAnswer = z.object({
  error: z.object({ code: z.string() }).optional(),
  query: z.object({
    pages: z.record(z.string(), z.object({
      index: z.number(),
      title: z.string(),
      imageinfo: z.array(z.object({ thumburl: z.string(), width: z.number(), height: z.number() })).optional(),
    })),
  }).optional(),
})

async function searchCommons(query: string): Promise<Photo[]> {
  const address = new URL('https://commons.wikimedia.org/w/api.php')
  address.search = String(new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrlimit: '12', gsrsearch: `${query} filetype:bitmap`,
    prop: 'imageinfo', iiprop: 'url|size', iiurlwidth: '1280',
  }))
  // The search there is often too busy for a moment.
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await pause(600)
    const answer = await readJson(address.href, commonsAnswer)
    if (answer.error) continue
    return Object.values(answer.query?.pages ?? {}).sort((a, b) => a.index - b.index).flatMap(({ title, imageinfo }) => {
      const image = imageinfo?.[0]
      if (!image || image.width < 600) return []
      return [{
        url: image.thumburl.split('?')[0] ?? '', title: title.replace(/^File:|\.\w+$/g, ''), size: `${image.width}×${image.height}` }]
    })
  }
  return []
}

const openverseAnswer = z.object({
  results: z.array(z.object({
    title: z.string().nullish(), url: z.string(), width: z.number().nullish(), height: z.number().nullish(),
  })),
})

async function searchOpenverse(query: string): Promise<Photo[]> {
  const { results } = await readJson(`https://api.openverse.org/v1/images/?page_size=12&q=${encodeURIComponent(query)}`, openverseAnswer)
  return results.filter(({ width, url }) => (width ?? 0) >= 600 && !url.includes('.svg')).map(({ title, url, width, height }) => {
    // Originals there can take tens of megabytes.
    const name = /^https:\/\/upload\.wikimedia\.org\/.*\/([^/?]+)/.exec(url)?.[1]
    return {
      url: name ? `https://commons.wikimedia.org/wiki/Special:FilePath/${name}?width=1280` : url,
      title: title ?? '', size: `${width}×${height}`,
    }
  })
}

export async function findPhotos({ query = '', page, skip = 0 }: { query?: string; page?: string; skip?: number }, browser: PhotoBrowser) {
  const found = page
    ? await browser.list(page)
    : await searchCommons(query).catch(() => []).then((photos) => (photos.length ? photos : searchOpenverse(query)))
  const checked = await browser.check(found.slice(skip, skip + 16).map((photo) => ({ ...photo, url: safe(photo.url) })))
  return { ...checked, left: Math.max(0, found.length - skip - 16) }
}

/** Puts the real addresses in place of the names that the model writes, as in `![Lake](photo:1a2b3c "left")`. */
export const linkPhotos = (text: string, photos: Record<string, string>) =>
  text.replace(/\(photo:(\w+)(?=[\s)])/g, (raw, name: string) => (photos[name] ? `(${photos[name]}` : raw))
