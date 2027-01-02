import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from './api'
import { App } from './App'
import { start } from './store'

/** Libraries quote the text they couldn't read, and that may be from a chat. The browser's own errors and React's don't. */
function report(error: unknown) {
  // The other side has logged it already.
  if (!(error instanceof Error) || error.message.startsWith('Error invoking remote method')) return
  const isPlain = ['TypeError', 'RangeError', 'ReferenceError'].includes(error.name) || error.message.startsWith('Minified React error')
  const stack = error.stack?.split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 6).map((line) => line.trim()).join('\n') ?? ''
  void api.reportError({ name: error.name, message: isPlain ? error.message : undefined, stack })
}
addEventListener('error', ({ error }) => report(error))
addEventListener('unhandledrejection', ({ reason }) => report(reason))

start()

/** The chats live in the main process, so a broken page can simply start again, but not in a loop. */
function onUncaughtError(error: unknown) {
  console.error(error)
  report(error)
  const last = Number(sessionStorage.getItem('reloaded') ?? 0)
  if (Date.now() - last < 10_000) return
  sessionStorage.setItem('reloaded', String(Date.now()))
  location.reload()
}

const root = document.getElementById('root')
if (root) createRoot(root, { onUncaughtError }).render(<StrictMode><App /></StrictMode>)

// A file dropped outside the chat must not replace the app.
for (const name of ['dragover', 'drop']) addEventListener(name, (event) => event.preventDefault())
