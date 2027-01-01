/** Finished parts of an answer appear at most this often, so the text doesn't jitter. */
const interval = 400
/** Text without a boundary in sight appears after this pause. */
const idle = 800

const fence = /^ {0,3}(`{3,}|~{3,})/
const listItem = /^\s*(?:[-*+]|\d+[.)])\s/
/** A heading, or a line that introduces the next one, is not worth showing alone. */
const introduces = /^(?:#{1,6}\s.*|\*\*.+\*\*:?|.*:)$/

/** The length of the text that forms finished paragraphs, list items and code blocks. */
export function finishedLength(text: string) {
  let finished = 0
  let open: string | undefined
  let start = 0
  let last = ''
  let isList = false
  for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', start)) {
    const line = text.slice(start, end)
    const marker = fence.exec(line)?.[1]
    if (open) {
      if (marker?.startsWith(open) && line.trim() === marker) {
        open = undefined
        finished = end + 1
        last = ''
      }
    } else if (marker) {
      open = marker
    } else if (!line.trim()) {
      if (last && !introduces.test(last)) finished = end + 1
      isList = false
    } else {
      if (isList && listItem.test(line)) finished = start
      isList ||= listItem.test(line)
      last = line.trim()
    }
    start = end + 1
  }
  // The next list item has begun, so the one before it is complete.
  if (!open && isList && listItem.test(text.slice(start))) finished = start
  return finished
}

/** Releases a growing text in finished parts. `now` is in milliseconds. */
export function createChunker() {
  let text = ''
  let visible = 0
  let shownAt = -Infinity
  let changedAt = 0

  return {
    get visibleText() {
      return text.slice(0, visible)
    },
    append(delta: string, now: number) {
      text += delta
      changedAt = now
    },
    /** The same text with its photo names turned into addresses. */
    replace(full: string) {
      text = full
    },
    /** Returns whether there is something new to show. */
    check(now: number) {
      if (visible === text.length || now - shownAt < interval) return false
      const length = now - changedAt >= idle ? text.length : finishedLength(text)
      if (length <= visible) return false
      visible = length
      shownAt = now
      return true
    },
  }
}

export type Chunker = ReturnType<typeof createChunker>
