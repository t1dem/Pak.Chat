import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { start } from './store'

start()

/** The chats live in the main process, so a broken page can simply start again, but not in a loop. */
function onUncaughtError(error: unknown) {
  console.error(error)
  const last = Number(sessionStorage.getItem('reloaded') ?? 0)
  if (Date.now() - last < 10_000) return
  sessionStorage.setItem('reloaded', String(Date.now()))
  location.reload()
}

const root = document.getElementById('root')
if (root) createRoot(root, { onUncaughtError }).render(<StrictMode><App /></StrictMode>)

// A file dropped outside the chat must not replace the app.
for (const name of ['dragover', 'drop']) addEventListener(name, (event) => event.preventDefault())
