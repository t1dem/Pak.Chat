import { isolateHistory } from '@codemirror/commands'
import { StateEffect, StateField, Transaction } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import type { TextChange } from './transcript'

/** Dictated text begins at `start`. What lies between `from` and `to` can still change. */
type Dictated = { start: number; from: number; to: number; isNew: boolean }

const setDictated = StateEffect.define<Dictated | undefined>()
const openText = Decoration.mark({ class: 'text-muted' })

/** Follows the dictated text while the user writes around it. */
export const dictated = StateField.define<Dictated | undefined>({
  create: () => undefined,
  update(value, { changes, effects }) {
    for (const effect of effects) if (effect.is(setDictated)) return effect.value
    if (!value || changes.empty) return value
    const from = changes.mapPos(value.from, 1)
    return { ...value, start: changes.mapPos(value.start, 1), from, to: Math.max(from, changes.mapPos(value.to, -1)) }
  },
  provide: (field) => EditorView.decorations.from(field, (value) =>
    (value && !value.isNew && value.from < value.to ? Decoration.set(openText.range(value.from, value.to)) : Decoration.none)),
})

/** Text that is selected gives way to the first words. */
export function beginDictation(view: EditorView) {
  const { from, to } = view.state.selection.main
  view.dispatch({ effects: setDictated.of({ start: from, from, to, isNew: true }), annotations: isolateHistory.of('before') })
}

/** With `isReset` everything dictated so far is written anew. */
export function writeDictation(view: EditorView, { final, open }: TextChange, isReset = false) {
  const value = view.state.field(dictated)
  if (!value) return
  const from = isReset ? value.start : value.from
  const needsSpace = from === value.start && /\S/.test(view.state.sliceDoc(Math.max(0, from - 1), from))
  const settled = final && `${needsSpace ? ' ' : ''}${final}`
  const insert = settled + (open && `${needsSpace && !final ? ' ' : ''}${open}`)
  const { main } = view.state.selection
  const isCaretInside = main.from >= from && main.to <= value.to
  const to = from + insert.length
  view.dispatch({
    changes: { from, to: value.to, insert },
    effects: setDictated.of({ start: value.start, from: from + settled.length, to, isNew: false }),
    ...(isCaretInside && { selection: { anchor: to }, scrollIntoView: true }),
    // One ⌘Z takes back the whole dictation: as with a composed character, what follows belongs to the first change.
    annotations: Transaction.userEvent.of(value.isNew ? 'input.dictate' : 'input.type.compose'),
  })
}

export function endDictation(view: EditorView) {
  const value = view.state.field(dictated)
  if (!value) return
  const needsSpace = !value.isNew && value.to > value.start && /[\p{L}\p{N}]/u.test(view.state.sliceDoc(value.to, value.to + 1))
  view.dispatch({
    ...(needsSpace && { changes: { from: value.to, insert: ' ' } }),
    effects: setDictated.of(undefined), annotations: [isolateHistory.of('after'), Transaction.userEvent.of('input.type.compose')],
  })
}
