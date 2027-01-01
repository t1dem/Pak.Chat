import { hideToast, useStore } from '../store'
import { Button, cx } from './kit'

/** A short note in the header, where it covers no messages. The pointer on it stops its time. */
export function Toast() {
  const toast = useStore((state) => state.toast)
  if (!toast) return
  const { id, icon: Icon, text, undo } = toast
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2.5 z-20 flex justify-end px-3">
      <div
        key={id}
        role="status"
        className={cx('toast no-drag pointer-events-auto flex h-9 min-w-0 items-center gap-2 rounded-xl bg-raised pl-3 shadow-float', undo ? 'pr-1' : 'pr-3.5')}
        style={{ animationDelay: `0s, ${undo ? 5 : 1.8}s` }}
        onAnimationEnd={({ animationName }) => animationName === 'toast-out' && hideToast(id)}
      >
        <Icon size={15} strokeWidth={1.8} className="text-muted" />
        <span className="truncate">{text}</span>
        {undo && (
          <Button
            className="ml-2"
            onClick={() => {
              undo()
              hideToast(id)
            }}
          >
            Undo
          </Button>
        )}
      </div>
    </div>
  )
}
