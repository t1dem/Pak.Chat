// Runs inside a visual, beside the scripts of the model. The app can't look in, so this tells it
// how high the content is, what is selected and where the commented pieces of text are.
{
  const send = (message) => parent.postMessage(message, '*')
  let marks = []

  // For the scripts of the model: offers the user a text to send.
  window.reply = (text) => send({ reply: String(text) })

  const textNodes = () => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const nodes = []
    while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('script, style')) nodes.push(walker.currentNode)
    return nodes
  }

  const lastRect = (range) => {
    const { x, y, width, height } = [...range.getClientRects()].findLast((rect) => rect.width > 0) ?? range.getBoundingClientRect()
    return { x, y, width, height }
  }

  const toRange = ({ start, end }) => {
    const range = document.createRange()
    let position = 0
    let hasStart = false
    for (const node of textNodes()) {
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

  const readSelection = () => {
    const selection = getSelection()
    const quote = selection.toString().trim()
    if (selection.isCollapsed || !quote) return null
    const range = selection.getRangeAt(0)
    let position = 0
    let start
    let end = 0
    for (const node of textNodes()) {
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
    return start === undefined ? null : { quote, start, end, rect: lastRect(range) }
  }

  const place = () => {
    const found = marks.map((mark) => ({ ...mark, range: toRange(mark) })).filter(({ range }) => range)
    CSS.highlights.set('comments', new Highlight(...found.map(({ range }) => range)))
    CSS.highlights.set('comment-active', new Highlight(...found.filter(({ isActive }) => isActive).map(({ range }) => range)))
    send({ places: Object.fromEntries(found.map(({ id, range }) => [id, lastRect(range)])) })
  }

  // The pointer is often released outside the frame, where nothing is heard of it. So what counts is that the selection rests.
  let resting
  document.addEventListener('selectionchange', () => {
    clearTimeout(resting)
    resting = setTimeout(() => send({ selected: readSelection() }), 200)
  })
  addEventListener('pointerdown', () => send({ isPressed: true }))
  addEventListener('scroll', place, true)
  addEventListener('message', ({ source, data }) => {
    if (source !== parent) return
    if (data.isDeselected) getSelection().removeAllRanges()
    if (!data.marks) return
    marks = data.marks
    place()
  })
  // The frame can't leave its address, so a link would only replace the visual with an empty page.
  addEventListener('click', (event) => event.target.closest?.('a[href]:not([href^="#"])') && event.preventDefault())
  addEventListener('load', () => send({ isReady: true }))
  new ResizeObserver(() => {
    send({ height: document.documentElement.getBoundingClientRect().height })
    if (marks.length) place()
  }).observe(document.documentElement)
}
