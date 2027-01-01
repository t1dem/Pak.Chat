import { history, undo } from '@codemirror/commands'
import { EditorState, type Transaction, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { expect, test } from 'vitest'
import { beginDictation, dictated, endDictation, writeDictation } from '../src/renderer/src/speech/field'

/** The field without a page to draw it on. */
function field(doc: string, anchor = doc.length, head = anchor) {
  const view = {
    state: EditorState.create({ doc, selection: { anchor, head }, extensions: [history(), dictated] }),
    dispatch(change: Transaction | TransactionSpec) {
      view.state = 'state' in change ? change.state : view.state.update(change).state
    },
  }
  return { view: view as unknown as EditorView, text: () => view.state.doc.toString(), caret: () => view.state.selection.main.head }
}

test('dictated words grow at the caret, and one undo takes all of them back', () => {
  const { view, text, caret } = field('Привет,мир', 7)
  beginDictation(view)
  writeDictation(view, { final: '', open: 'открой' })
  writeDictation(view, { final: '', open: 'Открой файл' })
  expect(text()).toBe('Привет, Открой файлмир')
  writeDictation(view, { final: 'Открой файлы.', open: ' И' })
  expect(caret()).toBe('Привет, Открой файлы. И'.length)
  writeDictation(view, { final: ' И всё', open: '' })
  endDictation(view)
  expect(text()).toBe('Привет, Открой файлы. И всё мир')
  undo(view)
  expect(text()).toBe('Привет,мир')
})

test('what the user writes meanwhile stays, and another language rewrites only what was dictated', () => {
  const { view, text, caret } = field('Note: ')
  beginDictation(view)
  writeDictation(view, { final: 'Privet.', open: ' kak' })
  view.dispatch({ changes: { from: 0, insert: '# ' }, selection: { anchor: 0 } })
  view.dispatch({ changes: { from: view.state.doc.length, insert: '!' } })
  writeDictation(view, { final: '', open: 'Привет. Как дела' }, true)
  expect(text()).toBe('# Note: Привет. Как дела!')
  expect(caret()).toBe(0)
  writeDictation(view, { final: 'Привет. Как дела?', open: '' })
  expect(text()).toBe('# Note: Привет. Как дела?!')
})

test('selected text gives way to the first words, and stays if nothing is said', () => {
  const silent = field('old text', 0, 3)
  beginDictation(silent.view)
  endDictation(silent.view)
  expect(silent.text()).toBe('old text')
  const spoken = field('old text', 0, 3)
  beginDictation(spoken.view)
  writeDictation(spoken.view, { final: 'New', open: '' })
  endDictation(spoken.view)
  expect(spoken.text()).toBe('New text')
})
