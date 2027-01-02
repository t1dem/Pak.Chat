import { Dialog } from '@base-ui/react/dialog'
import { Menu } from '@base-ui/react/menu'
import { Tooltip } from '@base-ui/react/tooltip'
import type { Provider } from '@shared/types'
import { Check, ChevronRight, Copy, LoaderCircle, type LucideIcon } from 'lucide-react'
import { type ComponentProps, isValidElement, type ReactElement, type ReactNode, type Ref, useEffect, useRef, useState } from 'react'
import chatgpt from './chatgpt.svg?raw'
import claude from './claude.svg?raw'

export const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')

const surface = 'no-drag rounded-xl bg-raised shadow-float outline-none animate-appear'

type IconButtonProps = Omit<ComponentProps<'button'>, 'children'> & {
  icon: LucideIcon | ReactElement
  label: string
  shortcut?: string
  size?: 'small' | 'normal'
  ref?: Ref<HTMLButtonElement>
}

/** A button without text. Its name shows up under the pointer, so no icon has to be guessed. */
export function IconButton({ icon: Icon, label, shortcut, size = 'normal', className, ...props }: IconButtonProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <button
            type="button"
            aria-label={label}
            {...props}
            className={cx(
              'grid shrink-0 place-items-center rounded-lg text-muted enabled:hover:bg-hover enabled:hover:text-text enabled:active:bg-press data-popup-open:bg-hover data-popup-open:text-text',
              size === 'small' ? 'size-6' : 'size-7',
              className,
            )}
          />
        }
      >
        {isValidElement(Icon) ? Icon : <Icon size={size === 'small' ? 14 : 16} strokeWidth={1.8} />}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6} className="z-50">
          <Tooltip.Popup className="flex gap-2 rounded-lg bg-raised px-2 py-1 text-xs shadow-float animate-appear">
            {label}
            {shortcut && <span className="text-faint">{shortcut}</span>}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

/** The element around the picture turns, because a turning SVG is painted again for every frame. */
export const Spinner = ({ size, label }: { size: number; label?: string }) => (
  <span role={label && 'img'} aria-label={label} className="block animate-spin text-muted will-change-transform"><LoaderCircle size={size} /></span>
)

export function CopyButton({ copy, label = 'Copy', size }: { copy: () => void | Promise<void>; label?: string; size?: 'small' }) {
  const [isCopied, setCopied] = useState(false)
  useEffect(() => {
    if (!isCopied) return
    const timer = setTimeout(() => setCopied(false), 1400)
    return () => clearTimeout(timer)
  }, [isCopied])
  return (
    <IconButton
      icon={isCopied ? Check : Copy}
      label={isCopied ? 'Copied' : label}
      size={size}
      onClick={async () => {
        await copy()
        setCopied(true)
      }}
    />
  )
}

export function Button({ kind = 'plain', className, ...props }: ComponentProps<'button'> & { kind?: 'plain' | 'main' | 'danger' | 'quiet' }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'h-7 shrink-0 rounded-lg font-medium whitespace-nowrap',
        kind === 'quiet' ? 'px-1.5 text-muted hover:bg-hover hover:text-text' : 'px-3',
        kind === 'plain' && 'bg-hover enabled:hover:bg-press',
        kind === 'main' && 'bg-strong text-on-strong enabled:hover:opacity-85',
        kind === 'danger' && 'bg-danger-fill text-white enabled:hover:opacity-85',
        className,
      )}
    />
  )
}

/** Asks for a second click on itself. Leaving the button takes the question back. */
export function SureButton({ onSure, isQuiet, className, children, ...props }: ComponentProps<'button'> & { onSure: () => void; isQuiet?: boolean }) {
  const [isSure, setSure] = useState(false)
  const askedAt = useRef(0)
  return (
    <Button
      {...props}
      kind={isSure ? 'danger' : isQuiet ? 'quiet' : 'plain'}
      className={className}
      onBlur={() => setSure(false)}
      onPointerLeave={() => setSure(false)}
      onKeyDown={(event) => event.repeat && event.preventDefault()}
      onClick={(event) => {
        if (!isSure) {
          askedAt.current = event.timeStamp
          return setSure(true)
        }
        // The second half of a double click is not an answer. A quick one later is.
        if (event.timeStamp - askedAt.current < 250) return
        setSure(false)
        onSure()
      }}
    >
      {isSure ? 'Sure?' : children}
    </Button>
  )
}

export const menuItem = 'flex h-7.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-left outline-none data-highlighted:bg-hover data-disabled:opacity-40'

export function MenuPopup({ children, finalFocus, ...position }: { children: ReactNode; finalFocus?: () => HTMLElement | null } & Pick<ComponentProps<typeof Menu.Positioner>, 'side' | 'align' | 'anchor' | 'sideOffset' | 'alignOffset'>) {
  return (
    <Menu.Portal>
      <Menu.Positioner sideOffset={4} className="z-40" {...position}>
        <Menu.Popup finalFocus={finalFocus} className={cx(surface, 'min-w-44 p-1')}>{children}</Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  )
}

export function MenuItem({ icon: Icon, isDanger, children, ...props }: ComponentProps<typeof Menu.Item> & { icon?: LucideIcon; isDanger?: boolean }) {
  return (
    <Menu.Item {...props} className={cx(menuItem, isDanger && 'text-danger')}>
      {Icon && <Icon size={15} strokeWidth={1.8} className={isDanger ? undefined : 'text-muted'} />}
      {children}
    </Menu.Item>
  )
}

/** A line of a menu that opens a list to pick one thing from, and shows what is picked. */
export function MenuChoice<Value extends string>({ name, value, options, onChange }: {
  name: string
  value: Value
  options: { value: Value; name: string }[]
  onChange: (value: Value) => void
}) {
  return (
    <Menu.SubmenuRoot>
      <Menu.SubmenuTrigger className={cx(menuItem, 'data-popup-open:bg-hover')}>
        <span className="flex-1">{name}</span>
        {/* All names lie on top of each other, so the menu is as wide as the longest and doesn't move when another is picked. */}
        <span className="grid pl-6 text-right text-muted">
          {options.map((option) => (
            <span key={option.value} className={cx('[grid-area:1/1]', option.value !== value && 'invisible')}>{option.name}</span>
          ))}
        </span>
        <ChevronRight size={14} className="-mr-1 text-muted" />
      </Menu.SubmenuTrigger>
      <MenuPopup sideOffset={6} alignOffset={-4}>
        <Menu.RadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <Menu.RadioItem key={option.value} value={option.value} className={menuItem}>
              <span className="flex-1">{option.name}</span>
              <Menu.RadioItemIndicator><Check size={14} /></Menu.RadioItemIndicator>
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </MenuPopup>
    </Menu.SubmenuRoot>
  )
}

export const MenuLine = () => <Menu.Separator className="mx-2.5 my-1 h-px bg-line" />

/** A window inside the window. */
/** Where the focus goes after a window that is only a short stop on the way to writing. */
export const messageField = () => document.querySelector<HTMLElement>('[role="textbox"][aria-label="Message"]')

export function Modal({ isOpen, onClose, label, className, children, top, finalFocus }: {
  isOpen: boolean
  onClose: () => void
  label: string
  className?: string
  children: ReactNode
  /** Near the top edge instead of the middle. */
  top?: boolean
  finalFocus?: () => HTMLElement | null
}) {
  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-30 bg-shade transition-opacity duration-100 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Viewport className={cx('fixed inset-0 z-30 flex justify-center p-6', top ? 'items-start pt-[14vh]' : 'items-center')}>
          <Dialog.Popup aria-label={label} finalFocus={finalFocus} className={cx(surface, 'max-h-full max-w-full overflow-hidden rounded-2xl', className)}>
            {children}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function Confirm({ isOpen, onClose, title, text, action, onConfirm }: {
  isOpen: boolean
  onClose: () => void
  title: ReactNode
  text: string
  action: string
  onConfirm: () => void
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} label={action} className="w-80 p-5">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      <p className="mt-1.5 text-muted">{text}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          kind="danger"
          onClick={() => {
            onClose()
            onConfirm()
          }}
        >
          {action}
        </Button>
      </div>
    </Modal>
  )
}

/** A mark with one color has to follow the theme. */
const logos: Record<Provider, { svg: string; hasOneColor: boolean }> = {
  claude: { svg: claude, hasOneColor: false },
  chatgpt: { svg: chatgpt, hasOneColor: true },
}

export function ProviderLogo({ provider, size = 16 }: { provider: Provider; size?: number }) {
  const { svg, hasOneColor } = logos[provider]
  const address = `data:image/svg+xml,${encodeURIComponent(svg)}`
  if (hasOneColor) {
    return <span aria-hidden className="shrink-0 bg-text" style={{ width: size, height: size, mask: `url("${address}") center / contain no-repeat` }} />
  }
  return <img alt="" src={address} width={size} height={size} className="shrink-0" />
}

export { surface }
