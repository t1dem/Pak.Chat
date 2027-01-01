import { history, historyKeymap, insertNewline, standardKeymap } from '@codemirror/commands'
import { EditorState, Prec, Transaction } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, MatchDecorator, placeholder, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { chatId } from '@shared/types'
import { type Ref, useEffect, useImperativeHandle, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ChatTile } from './ChatTile'
import { stopDictation } from './speech/session'
import { dictated } from './speech/field'
import { useStore } from './store'

class Tile extends WidgetType {
  private root?: Root
  constructor(readonly id: string) {
    super()
  }
  override eq(other: Tile) {
    return other.id === this.id
  }
  override toDOM() {
    const element = document.createElement('span')
    this.root = createRoot(element)
    this.root.render(<ChatTile id={this.id} />)
    return element
  }
  override destroy() {
    const { root } = this
    // React may be in the middle of its own work when the editor lets go of a tile.
    setTimeout(() => root?.unmount())
  }
}

const isChat = (id: string) => useStore.getState().chats.some((chat) => chat.id === id.toLowerCase())

const matcher = new MatchDecorator({
  regexp: new RegExp(chatId, 'gi'),
  decoration: ([id]) => (isChat(id) ? Decoration.replace({ widget: new Tile(id) }) : null),
})

/** Shows the id of a chat as one piece with the name of the chat. The text itself keeps the id. */
const tiles = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = matcher.createDeco(view)
    }
    update(update: ViewUpdate) {
      this.decorations = matcher.updateDeco(update, this.decorations)
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
    provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
  },
)

/** Keeps a pasted chat apart from the words and the chats around it. */
function pasteChat(view: EditorView, event: ClipboardEvent) {
  const id = event.clipboardData?.getData('text/plain').trim() ?? ''
  if (!isChat(id)) return false
  const { from, to } = view.state.selection.main
  const isWord = (start: number, end: number) => /[\p{L}\p{N}]/u.test(view.state.sliceDoc(Math.max(0, start), end))
  view.dispatch({
    ...view.state.replaceSelection(`${isWord(from - 1, from) ? ' ' : ''}${id}${isWord(to, to + 1) ? ' ' : ''}`),
    scrollIntoView: true, userEvent: 'input.paste',
  })
  return true
}

const look = EditorView.theme({
  '&': { maxHeight: '30vh', fontSize: '15px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.4' },
  '.cm-content': { padding: '12px 0 8px', caretColor: 'var(--text)' },
  '.cm-line': { padding: '0 16px' },
  '.cm-placeholder': { color: 'var(--faint)' },
})

type Props = {
  value: string
  onChange: (value: string) => void
  /** Returns whether it took care of the event, so that the field leaves it alone. */
  onPaste: (event: ClipboardEvent) => boolean
  onSend: (isOpposite: boolean) => void
  /** Return alone starts a new line. */
  isReturnPlain: boolean
  onEscape: () => void
  ref?: Ref<{ focusEnd: () => void; view: () => EditorView | undefined }>
}

/** The field for a message. It holds plain text, like a textarea. */
export function MessageField({ value, ref, ...handlers }: Props) {
  const element = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(undefined)
  const latest = useRef(handlers)
  latest.current = handlers

  useEffect(() => {
    const send = (isOpposite: boolean) => {
      latest.current.onSend(isOpposite)
      return true
    }
    const withMod = { run: () => send(!latest.current.isReturnPlain), shift: () => send(true) }
    const created = new EditorView({
      parent: element.current ?? undefined,
      state: EditorState.create({
        doc: value,
        extensions: [
          Prec.highest(keymap.of([
            { key: 'Enter', run: (view) => (latest.current.isReturnPlain ? insertNewline(view) : send(false)), shift: insertNewline },
            { key: 'Mod-Enter', ...withMod },
            { key: 'Ctrl-Enter', ...withMod },
            { key: 'Escape', run: () => (latest.current.onEscape(), true) },
          ])),
          history(), keymap.of([...historyKeymap, ...standardKeymap]), EditorView.lineWrapping, placeholder('Message'), tiles, dictated, look,
          EditorView.contentAttributes.of({ 'aria-label': 'Message', spellcheck: 'true' }),
          EditorView.updateListener.of((update) => update.docChanged && latest.current.onChange(update.state.doc.toString())),
          EditorView.domEventHandlers({
            paste: (event, view) => latest.current.onPaste(event) || pasteChat(view, event),
            // Files go to the window, which attaches them.
            drop: (event) => Boolean(event.dataTransfer?.types.includes('Files')),
          }),
        ],
      }),
    })
    view.current = created
    return () => {
      stopDictation()
      created.destroy()
    }
  }, [])

  // The text also changes from outside: a sent message leaves, an edited one comes in.
  useEffect(() => {
    const current = view.current
    if (!current || current.state.doc.toString() === value) return
    stopDictation()
    current.dispatch({
      changes: { from: 0, to: current.state.doc.length, insert: value },
      selection: { anchor: value.length },
      annotations: Transaction.addToHistory.of(false),
    })
  }, [value])

  useImperativeHandle(ref, () => ({
    focusEnd() {
      const current = view.current
      current?.dispatch({ selection: { anchor: current.state.doc.length }, scrollIntoView: true })
      current?.focus()
    },
    view: () => view.current,
  }), [])

  return <div ref={element} className="select-text" />
}
