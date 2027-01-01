import { ArrowUp, LoaderCircle, Pencil, Play, Plus, Square } from 'lucide-react'
import { type ComponentRef, useEffect, useRef } from 'react'
import { create } from 'zustand'
import { api } from './api'
import { Attachments } from './Attachments'
import { CommentChips } from './Comments'
import { FileError, readFile } from './files/read'
import { MessageField } from './MessageField'
import { ModelPicker } from './ModelPicker'
import { DictationButton, DictationProblem } from './speech/Dictation'
import { finishDictation, useDictation } from './speech/session'
import { addFiles, cancelEditing, canSend, changeDraft, isRunning, send, stop, useStore } from './store'
import { Button, cx, IconButton } from './ui/kit'
import { Notice } from './ui/Notice'

/** `failed` are the files of the last attempt that couldn't be attached. */
const useImport = create<{ reading: number; failed: { name: string; reason: string }[] }>(() => ({ reading: 0, failed: [] }))
const forgetFailed = () => useImport.setState({ failed: [] })

/** Reads the files one after another, so a dozen large ones don't fill the memory. */
export async function attach(files: Iterable<File>) {
  const { chatId } = useStore.getState()
  useImport.setState(({ reading }) => ({ reading: reading + 1, failed: [] }))
  for (const file of files) {
    try {
      const added = await api.addFile(await readFile(file))
      // The reader may have moved on to another chat.
      if (useStore.getState().chatId === chatId) addFiles([added])
    } catch (error) {
      const reason = error instanceof FileError ? error.message : 'It couldn’t be saved. Try again.'
      if (useStore.getState().chatId === chatId) useImport.setState(({ failed }) => ({ failed: [...failed, { name: file.name, reason }] }))
    }
  }
  useImport.setState(({ reading }) => ({ reading: reading - 1 }))
}

function paste(event: ClipboardEvent) {
  const files = [...(event.clipboardData?.files ?? [])]
  // Word and Excel put a picture next to the copied text. The text is what the user wants.
  if (!files.length || event.clipboardData?.types.includes('text/plain')) return false
  void attach(files.map((file) => (file.name === 'image.png' ? new File([file], 'Screenshot.png', { type: file.type }) : file)))
  return true
}

const round = 'grid size-8 shrink-0 place-items-center rounded-full'
const main = 'bg-strong text-on-strong enabled:hover:opacity-85 disabled:bg-press disabled:text-muted disabled:opacity-100'

export function Composer() {
  const draft = useStore((state) => state.draft)
  const chatId = useStore((state) => state.chatId)
  const editing = useStore((state) => state.editing)
  const queue = useStore((state) => state.view?.queue)
  const isAnswering = useStore(isRunning)
  const isReady = useStore(canSend)
  const sendWith = useStore((state) => state.settings.sendWith)
  const { reading, failed } = useImport()
  const isDictating = useDictation((state) => state.phase !== 'off')
  const field = useRef<ComponentRef<typeof MessageField>>(null)
  const picker = useRef<HTMLInputElement>(null)

  useEffect(() => field.current?.focusEnd(), [chatId, editing?.messageId])
  useEffect(() => forgetFailed, [chatId])

  const hasContent = draft.text.trim() !== '' || draft.files.length > 0 || draft.comments.length > 0
  const canResume = !isAnswering && !hasContent && queue?.held && queue.items.length > 0
  const submit = async (isOpposite = false) => {
    if (reading) return
    forgetFailed()
    // The last words are still on their way into the field.
    if (isDictating && !(await finishDictation())) return
    void send(isOpposite)
  }

  return (
    <div className="glass rounded-[22px]">
      {editing && (
        <div className="flex items-center gap-2 px-4 pt-3 text-xs text-muted">
          <Pencil size={13} />
          Editing message
          <button type="button" className="ml-auto hover:text-text" onClick={cancelEditing}>Cancel</button>
        </div>
      )}
      {draft.files.length > 0 && (
        <div className="px-3 pt-3">
          <Attachments files={draft.files} onRemove={(id) => changeDraft({ files: draft.files.filter((file) => file.id !== id) })} />
        </div>
      )}
      {draft.comments.length > 0 && <CommentChips />}
      {failed.length > 0 && (
        <div className="px-3 pt-3"><Notice
          title={failed.length === 1 ? `${failed[0]?.name} wasn’t attached` : `${failed.length} files weren’t attached`}
          className="max-h-40 overflow-y-auto"
          onClose={forgetFailed}
        >
          {failed.length === 1 ? failed[0]?.reason : failed.map(({ name, reason }, index) => (
            <p key={index}><span className="text-text">{name}</span>: {reason}</p>
          ))}
        </Notice></div>
      )}
      <DictationProblem />
      <MessageField
        ref={field}
        value={draft.text}
        onChange={(text) => changeDraft({ text })}
        onPaste={paste}
        onSend={submit}
        isReturnPlain={sendWith === 'modReturn'}
        onEscape={() => {
          if (isDictating) void finishDictation()
          else if (editing) cancelEditing()
          else if (isAnswering) stop()
        }}
      />
      <div className="flex items-center gap-1 px-1.5 pb-1.5">
        <IconButton
          icon={reading ? LoaderCircle : Plus}
          label="Attach files"
          disabled={reading > 0}
          className={cx('rounded-full', reading > 0 && 'animate-spin')}
          onClick={() => picker.current?.click()}
        />
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            void attach([...(event.target.files ?? [])])
            event.target.value = ''
          }}
        />
        <ModelPicker />
        <div className="ml-auto flex items-center gap-1.5">
          <DictationButton view={() => field.current?.view()} />
          {canResume && chatId && (
            <Button kind="main" className="flex h-8 items-center gap-1.5 rounded-full!" disabled={!isReady} onClick={() => api.resume(chatId)}>
              <Play size={13} fill="currentColor" />
              Resume
            </Button>
          )}
          {/* One button: it stops the answer until there is something to send. */}
          {isAnswering && !hasContent && (
            <button type="button" aria-label="Stop" title="Stop (Esc)" className={cx(round, main)} onClick={stop}>
              <Square size={12} fill="currentColor" />
            </button>
          )}
          {(!isAnswering || hasContent) && !canResume && (
            <button type="button" aria-label="Send" title={`Send (${sendWith === 'return' ? 'Return' : '⌘ Return'})`} className={cx(round, main)} disabled={!hasContent || !isReady || reading > 0} onClick={() => submit()}>
              <ArrowUp size={17} strokeWidth={2.4} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
