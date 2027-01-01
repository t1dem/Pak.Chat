/** The text of a message without buttons and steps, which come and go. */
function textNodes(message: Element) {
  const walker = document.createTreeWalker(message, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
    if (node instanceof Element) return node.matches('[data-skip]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
    return NodeFilter.FILTER_ACCEPT
  })
  const nodes: Text[] = []
  while (walker.nextNode()) if (walker.currentNode instanceof Text) nodes.push(walker.currentNode)
  return nodes
}

/** Finds the part of a message that two positions in its text enclose. */
export function toRange(message: Element, start: number, end: number) {
  const range = document.createRange()
  let position = 0
  let hasStart = false
  for (const node of textNodes(message)) {
    const next = position + node.length
    if (!hasStart && start < next) {
      range.setStart(node, start - position)
      hasStart = true
    }
    if (hasStart && end <= next) {
      range.setEnd(node, end - position)
      return range
    }
    position = next
  }
}

/** The selected part of an answer, if the selection is inside a single one. */
export function readSelection() {
  const selection = getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return
  const range = selection.getRangeAt(0)
  const parent = range.commonAncestorContainer
  const message = (parent instanceof Element ? parent : parent.parentElement)?.closest('[data-role="assistant"]')
  const messageId = message?.getAttribute('data-message')
  const quote = selection.toString().trim()
  if (!message || !messageId || !quote) return
  let position = 0
  let start: number | undefined
  let end = 0
  for (const node of textNodes(message)) {
    if (range.intersectsNode(node)) {
      const from = node === range.startContainer ? range.startOffset : 0
      const to = node === range.endContainer ? range.endOffset : node.length
      if (to > from) {
        start ??= position + from
        end = position + to
      }
    }
    position += node.length
  }
  if (start !== undefined) return { messageId, quote, start, end }
}
