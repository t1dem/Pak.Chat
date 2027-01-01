import { flushSync } from 'react-dom'

declare global {
  interface Element {
    /** Newer than the types of TypeScript. */
    startViewTransition(change: () => Promise<void>): ViewTransition
  }
}

/** Shows another profile in the sidebar. `side` is where it stands: 1 is on the right, -1 on the left. The look is in styles.css. */
export async function slideProfiles(side: 1 | -1, change: () => Promise<void>) {
  const sidebar = document.querySelector<HTMLElement>('aside')
  if (!sidebar || matchMedia('(prefers-reduced-motion: reduce)').matches) return change()
  sidebar.style.setProperty('--side', String(side))
  // Only the sidebar takes part. The rest of the window goes on as usual.
  const transition = sidebar.startViewTransition(async () => {
    await change()
    flushSync(() => {})
  })
  // The next switch cuts this one short, which is no error.
  transition.ready.catch(() => {})
  await transition.updateCallbackDone
}
