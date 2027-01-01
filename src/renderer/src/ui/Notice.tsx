import { CircleAlert, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { cx, IconButton } from './kit'

/** Something went wrong: what it was, what to do about it, and the button that does it. */
export function Notice({ title, children, action, onClose, className }: {
  title: ReactNode
  children?: ReactNode
  action?: ReactNode
  onClose?: () => void
  className?: string
}) {
  return (
    <div role="alert" className={cx('flex items-start gap-2.5 rounded-xl bg-warning/10 py-2.5 pr-2.5 pl-3 text-[13px] leading-5', className)}>
      <CircleAlert size={16} strokeWidth={2} className="mt-0.5 text-warning" />
      <div className="min-w-0 flex-1 wrap-anywhere select-text">
        <p className="font-medium">{title}</p>
        {children && <div className="whitespace-pre-line text-muted">{children}</div>}
      </div>
      {action && <div className="self-center">{action}</div>}
      {onClose && <IconButton size="small" icon={X} label="Close" className="-my-0.5" onClick={onClose} />}
    </div>
  )
}
