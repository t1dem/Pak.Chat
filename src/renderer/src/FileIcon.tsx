import type { ReactNode } from 'react'
import { extensionOf, kindOf } from './files/kinds'

const line = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const

type Look = { color: string; symbol?: ReactNode }

const word: Look = { color: '#2468c4', symbol: <path {...line} strokeWidth="2.2" d="M8 17.5h14M8 22.5h14M8 27.5h14M8 32.2h8" /> }
const sheet: Look = {
  color: '#1b7f49',
  symbol: <path fillRule="evenodd" d="M9 16.5h12a2.5 2.5 0 0 1 2.5 2.5v10a2.5 2.5 0 0 1-2.5 2.5H9A2.5 2.5 0 0 1 6.5 29V19A2.5 2.5 0 0 1 9 16.5ZM8.3 21.4V24h4.2v-2.6ZM14.3 21.4V24h7.4v-2.6ZM8.3 25.8v2.7a1.2 1.2 0 0 0 1.2 1.2h3v-3.9ZM14.3 25.8v3.9h6.2a1.2 1.2 0 0 0 1.2-1.2v-2.7Z" />,
}
const text: Look = { color: '#7b7b83', symbol: <path {...line} strokeWidth="1.8" d="M8 19h14M8 24h14M8 29h8" /> }
const code: Look = { color: '#4d4d55', symbol: <path {...line} strokeWidth="2.2" d="M10.5 19.5 6.8 24l3.7 4.5M19.5 19.5l3.7 4.5-3.7 4.5M16.4 18l-2.8 12" /> }
/** Nothing is known about what is inside. */
const unknown: Look = { color: '#8d8d95' }

const looks: Record<string, Look> = {
  PDF: {
    color: '#d93a30',
    // From vscode-icons (MIT).
    symbol: <path transform="translate(-9.9 1.9) scale(1.3)" stroke="currentColor" strokeWidth=".55" d="M21.78 20.26s3.19-.58 3.19.5s-1.98.65-3.19-.5m-2.36.07a8 8 0 0 0-1.47.5l.4-.9c.4-.9.82-2.13.82-2.13a14 14 0 0 0 1.65 2.25a13 13 0 0 0-1.4.3Zm-1.26-6.5c0-.95.3-1.2.55-1.2s.5.11.51.94A11 11 0 0 1 18.7 16a4.4 4.4 0 0 1-.54-2.16Zm-4.65 10.52c-.98-.58 2.05-2.38 2.6-2.44c0 0-1.6 3.06-2.6 2.44M25.9 20.9c-.01-.1-.1-1.21-2.07-1.16a14 14 0 0 0-2.45.17a13 13 0 0 1-2.02-2.65a12 12 0 0 0 .63-3.1c-.03-1.2-.32-1.9-1.24-1.88s-1.05.8-.93 2a9 9 0 0 0 .66 2.35s-.42 1.32-.98 2.64s-.95 2-.95 2a10 10 0 0 0-2.72 1.4c-.83.77-1.16 1.36-.73 1.95c.37.5 1.68.62 2.85-.91a23 23 0 0 0 1.7-2.5s1.79-.49 2.34-.62s1.23-.24 1.23-.24s1.63 1.64 3.2 1.58s1.5-.94 1.48-1.03" />,
  },
  Word: word,
  Document: word,
  Excel: sheet,
  Spreadsheet: sheet,
  CSV: sheet,
  TSV: sheet,
  PowerPoint: { color: '#c8570b', symbol: <path d="M14 17.2V25h7.8A7.8 7.8 0 1 1 14 17.2ZM16.2 15.2a7.6 7.6 0 0 1 7.6 7.6h-7.6Z" /> },
  Text: text,
  Log: text,
  Markdown: text,
  Video: { color: '#7a45c8', symbol: <path d="M10 18.1c0-1.4 1.5-2.2 2.7-1.5l9.2 5.7c1.1.7 1.1 2.3 0 3L12.7 31c-1.2.7-2.7-.1-2.7-1.5Z" /> },
  Audio: { color: '#c42f6b', symbol: <path d="M21.8 15.1a1 1 0 0 1 1.2 1v11.4a3.1 2.7 0 1 1-2-2.5v-5.2l-8 1.6v8.1a3.1 2.7 0 1 1-2-2.5v-8.7a1 1 0 0 1 .8-1Z" /> },
  Archive: {
    color: '#a87412',
    symbol: (
      <path
        fillRule="evenodd"
        d="M12 1h3v2.7h-3ZM15 3.7h3v2.7h-3ZM12 6.4h3v2.7h-3ZM15 9.1h3v2.7h-3ZM12 11.8h3v2.7h-3ZM15 14.5h3v2.7h-3ZM12.8 19h4.4a1 1 0 0 1 1 .9l.9 6.8a3 3 0 0 1-3 3.4h-2.2a3 3 0 0 1-3-3.4l.9-6.8a1 1 0 0 1 1-.9ZM13.8 24.8v2.4h2.4v-2.4Z"
      />
    ),
  },
}

function lookOf(name: string): Look {
  const kind = kindOf(name)
  return looks[kind.label] ?? (kind.view === 'code' ? code : extensionOf(name) ? unknown : text)
}

/** A sheet of paper in the color of the file's kind, with a symbol of what is inside. */
export function FileIcon({ name, size = 38 }: { name: string; size?: number }) {
  const { color, symbol } = lookOf(name)
  return (
    <svg aria-hidden width={(size * 30) / 38} height={size} viewBox="0 0 30 38" fill="currentColor" className="shrink-0 text-white">
      <path fill={color} d="M4.5 0h15.1L30 10.4v23.1a4.5 4.5 0 0 1-4.5 4.5h-21A4.5 4.5 0 0 1 0 33.5v-29A4.5 4.5 0 0 1 4.5 0Z" />
      <path fillOpacity=".35" d="M19.6 0v7.4a3 3 0 0 0 3 3H30Z" />
      {symbol}
    </svg>
  )
}
