export const extensionOf = (name: string) => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

/** How a file is called and opened. */
export type FileKind = { label: string; view: 'pdf' | 'word' | 'slides' | 'sheets' | 'markdown' | 'code' | 'text' | 'video' | 'audio' | 'none' }

const known: Record<string, FileKind> = {
  pdf: { label: 'PDF', view: 'pdf' },
  docx: { label: 'Word', view: 'word' },
  odt: { label: 'Document', view: 'word' },
  rtf: { label: 'Document', view: 'text' },
  pptx: { label: 'PowerPoint', view: 'slides' },
  ...Object.fromEntries(['xlsx', 'xlsm', 'xlsb', 'xls'].map((name) => [name, { label: 'Excel', view: 'sheets' } satisfies FileKind])),
  ods: { label: 'Spreadsheet', view: 'sheets' },
  csv: { label: 'CSV', view: 'sheets' },
  tsv: { label: 'TSV', view: 'sheets' },
  md: { label: 'Markdown', view: 'markdown' },
  txt: { label: 'Text', view: 'text' },
  log: { label: 'Log', view: 'text' },
  ...Object.fromEntries(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'wmv', 'mpg', 'mpeg', '3gp'].map((name) => [name, { label: 'Video', view: 'video' } satisfies FileKind])),
  ...Object.fromEntries(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'aiff', 'aif'].map((name) => [name, { label: 'Audio', view: 'audio' } satisfies FileKind])),
  ...Object.fromEntries(['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'jar', 'iso', 'dmg'].map((name) => [name, { label: 'Archive', view: 'none' } satisfies FileKind])),
  doc: { label: 'Word', view: 'none' },
  ppt: { label: 'PowerPoint', view: 'none' },
}

/** These are kept as they are, because their text alone doesn't show what they look like. */
const drawn = new Set(['pdf', 'docx', 'pptx', 'xlsx', 'xlsm', 'xlsb', 'xls', 'ods'])
export const needsOriginal = (name: string) => drawn.has(extensionOf(name))

const code = new Set(`js mjs cjs jsx ts mts cts tsx json jsonc html htm css scss less vue svelte py rb php go rs java kt kts swift c h cc cpp hpp m mm cs
  sh bash zsh fish ps1 bat sql yml yaml toml xml svg ini conf env lua pl r dart scala ex exs hs clj graphql proto tf gradle dockerfile`.split(/\s+/))

export function kindOf(name: string): FileKind {
  const extension = extensionOf(name)
  if (code.has(extension)) return { label: extension.toUpperCase(), view: 'code' }
  return known[extension] ?? { label: extension ? extension.toUpperCase() : 'Text', view: 'text' }
}
