import { Switch } from '@base-ui/react/switch'
import type { ReactNode } from 'react'
import { cx } from '../ui/kit'

/** Settings that belong together. */
export const Group = ({ children }: { children: ReactNode }) => (
  <section className="shrink-0 divide-y divide-line overflow-clip rounded-xl bg-hover">{children}</section>
)

export const Row = ({ name, text, children }: { name: ReactNode; text?: ReactNode; children?: ReactNode }) => (
  <div data-setting={typeof name === 'string' ? name : undefined} className="flex min-h-13 flex-wrap items-center gap-x-6 gap-y-2 px-3.5 py-2.5">
    <div className="min-w-40 flex-1">
      <h4 className="font-medium">{name}</h4>
      {text && <p className="text-xs text-muted">{text}</p>}
    </div>
    {children}
  </div>
)

/** One of a few things, all of them in view. */
export function Choice<Value extends string>({ label, value, options, onChange }: {
  label: string
  value: Value
  options: { value: Value; name: string }[]
  onChange: (value: Value) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 rounded-lg bg-hover p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className={cx('h-6 rounded-md px-3 font-medium', value === option.value ? 'bg-press' : 'text-muted hover:text-text')}
          onClick={() => onChange(option.value)}
        >
          {option.name}
        </button>
      ))}
    </div>
  )
}

export const Toggle = ({ label, isOn, onChange }: { label: string; isOn: boolean; onChange: (isOn: boolean) => void }) => (
  <Switch.Root
    aria-label={label}
    checked={isOn}
    onCheckedChange={onChange}
    className="flex h-5.5 w-9 shrink-0 rounded-full bg-press p-0.5 transition-colors data-checked:bg-accent"
  >
    <Switch.Thumb className="size-4.5 rounded-full bg-white shadow-sm transition-transform data-checked:translate-x-3.5" />
  </Switch.Root>
)
