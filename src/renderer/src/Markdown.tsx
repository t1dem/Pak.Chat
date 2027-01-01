import { Menu } from '@base-ui/react/menu'
import hljs from 'highlight.js/lib/common'
import { ClipboardCopy, Download, FileSpreadsheet, FileText, Sheet } from 'lucide-react'
import { type ComponentProps, createContext, memo, useContext, useMemo, useRef } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { readTable, type Table, tableActions } from './files/export'
import { Gallery, Photo } from './Photos'
import { rehypeSources, Source } from './Sources'
import { hideUnfinished, readPhotoTitle, readSource, splitBlocks } from './text'
import { rehypeIcons, TextIcon } from './TextIcon'
import { CopyButton, cx, IconButton, MenuItem, MenuPopup } from './ui/kit'
import { Visual } from './Visual'

/** The same as on GitHub: no scripts, styles or event handlers. Formulas are marked with a class. */
const schema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [['className', /^language-./, 'math-inline', 'math-display']],
  },
} satisfies typeof defaultSchema

const remarkPlugins: ComponentProps<typeof ReactMarkdown>['remarkPlugins'] = [remarkGfm, [remarkMath, { singleDollarTextMath: false }]]
const rehypePlugins: ComponentProps<typeof ReactMarkdown>['rehypePlugins'] = [
  rehypeRaw, [rehypeSanitize, schema], rehypeIcons, rehypeSources, [rehypeKatex, { errorColor: 'var(--warning)' }],
]

/** Colored code as HTML, if the language is known. */
export const highlight = (text: string, language: string) =>
  (hljs.getLanguage(language) ? hljs.highlight(text, { language, ignoreIllegals: true }).value : undefined)

function Code({ text, language }: { text: string; language?: string }) {
  const html = useMemo(
    () => (language ? highlight(text, language) : undefined),
    [text, language],
  )
  const copy = <CopyButton size="small" label="Copy code" copy={() => navigator.clipboard.writeText(text)} />
  return (
    <div className="relative clear-both my-[0.8em] overflow-hidden rounded-xl border border-line">
      <div data-skip className={cx('select-none', language ? 'flex h-8 items-center justify-between pr-1 pl-3.5 text-xs text-muted' : 'absolute top-1 right-1')}>
        {language && (hljs.getLanguage(language)?.name ?? language)}
        {copy}
      </div>
      <pre className={cx('code m-0! overflow-x-auto px-3.5 pb-3 font-mono text-[0.9em] leading-normal', language ? 'pt-1' : 'pt-3')}>
        {html === undefined ? <code>{text}</code> : <code dangerouslySetInnerHTML={{ __html: html }} />}
      </pre>
    </div>
  )
}

const TableContext = createContext(false)

function TableBlock({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLTableElement>(null)
  const act = (action: (table: Table) => unknown) => () => {
    if (ref.current) void action(readTable(ref.current))
  }
  return (
    <div className="group/table relative clear-both my-[0.8em]">
      <div className="overflow-x-auto">
        <table ref={ref} className="m-0! w-full border-collapse text-left [&_td]:border-t [&_td]:border-line [&_td]:py-2.5 [&_td]:align-top [&_td:not(:last-child)]:pr-6 [&_th]:py-2.5 [&_th]:font-semibold [&_th:not(:last-child)]:pr-6">
          {children}
        </table>
      </div>
      <div data-skip className="absolute top-1.5 right-0 flex rounded-lg bg-page opacity-0 select-none group-hover/table:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100">
        <Menu.Root>
          <Menu.Trigger render={<IconButton size="small" icon={ClipboardCopy} label="Copy table" />} />
          <MenuPopup align="end">
            <MenuItem icon={ClipboardCopy} onClick={act(tableActions.copy)}>Copy table</MenuItem>
            <MenuItem icon={FileText} onClick={act(tableActions.copyMarkdown)}>Copy as Markdown</MenuItem>
            <MenuItem icon={Sheet} onClick={act(tableActions.copyCsv)}>Copy as CSV</MenuItem>
          </MenuPopup>
        </Menu.Root>
        <Menu.Root>
          <Menu.Trigger render={<IconButton size="small" icon={Download} label="Download table" />} />
          <MenuPopup align="end">
            <MenuItem icon={FileSpreadsheet} onClick={act(tableActions.saveExcel)}>Excel</MenuItem>
            <MenuItem icon={Sheet} onClick={act(tableActions.saveCsv)}>CSV</MenuItem>
            <MenuItem icon={FileText} onClick={act(tableActions.saveMarkdown)}>Markdown</MenuItem>
          </MenuPopup>
        </Menu.Root>
      </div>
    </div>
  )
}

/** In the narrow cells of a table, every link named after its site is a source. */
function Link({ text, source, children, ...props }: ComponentProps<'a'> & { text: string; source?: string }) {
  const isInTable = useContext(TableContext)
  const url = props.href ?? ''
  const name = isInTable ? readSource(text, url) : source
  if (name) return <Source url={url} name={name} hasIcon={!isInTable} />
  return <a {...props} target="_blank" rel="noreferrer" title={url}>{children}</a>
}

const plainText = (node?: { children: { type: string; value?: string }[] }) => node?.children.map((child) => child.value ?? '').join('') ?? ''

const components: Components = {
  'text-icon': ({ name }) => <TextIcon name={name} />,
  a: ({ node, children, ...props }) => <Link {...props} text={plainText(node)} source={node?.properties.dataSource?.toString()}>{children}</Link>,
  img: ({ src, alt }) => (typeof src === 'string' && src ? <Photo url={src} alt={alt ?? ''} className="inline-block max-h-80 rounded-[10px]" /> : null),
  // Photos alone in a paragraph are part of the layout, not of the text.
  p({ node, children }) {
    const photos = node?.children.flatMap((child) => (child.type === 'element' && child.tagName === 'img' ? [child.properties] : [])) ?? []
    const isGallery = photos.length > 0 && node?.children.every((child) => (child.type === 'element' ? ['img', 'br'].includes(child.tagName) : child.type === 'text' && !child.value.trim()))
    if (!isGallery) return <p>{children}</p>
    const titles = photos.map(({ title }) => readPhotoTitle(String(title ?? '')))
    return (
      <Gallery
        place={titles[0]?.place ?? ''}
        photos={photos.map(({ src, alt }, index) => ({ url: String(src ?? ''), alt: String(alt ?? ''), caption: titles[index]?.caption ?? '' }))}
      />
    )
  },
  table: ({ children }) => <TableContext value={true}><TableBlock>{children}</TableBlock></TableContext>,
  pre({ node, children }) {
    const code = node?.children[0]
    if (code?.type !== 'element' || code.tagName !== 'code') return <pre>{children}</pre>
    const names = Array.isArray(code.properties.className) ? code.properties.className.map(String) : []
    const language = names.find((name) => name.startsWith('language-'))?.slice('language-'.length)
    const text = code.children.map((child) => (child.type === 'text' ? child.value : '')).join('')
    if (language === 'visual') return <Visual html={text} />
    return <Code text={text.replace(/\n$/, '')} language={language} />
  },
}

const Block = memo(({ text }: { text: string }) => (
  <div>
    <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>{text}</ReactMarkdown>
  </div>
))

export const Markdown = memo(({ text, isLive }: { text: string; isLive?: boolean }) => {
  const blocks = useMemo(() => splitBlocks(isLive ? hideUnfinished(text) : text), [text, isLive])
  return (
    <div className="markdown">
      {blocks.map((block, index) => <Block key={index} text={block} />)}
    </div>
  )
})
