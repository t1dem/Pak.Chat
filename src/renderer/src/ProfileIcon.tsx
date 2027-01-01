import { Icon, Search } from 'lucide-react'
import { useState } from 'react'
import { findIcons, iconNode } from './profile-icons'
import { cx } from './ui/kit'

export const ProfileIcon = ({ name, size = 16 }: { name: string; size?: number }) => (
  <Icon iconNode={iconNode(name)} size={size} strokeWidth={1.8} aria-hidden />
)

export function IconPicker({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [query, setQuery] = useState('')
  const names = findIcons(query)
  return (
    <>
      <label className="mt-2 flex h-8 shrink-0 items-center gap-2 rounded-lg bg-hover px-2.5">
        <Search size={16} strokeWidth={1.8} className="text-muted" />
        <input
          value={query}
          placeholder="Search icons"
          className="min-w-0 flex-1 bg-transparent select-text"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            // Otherwise the key would save the profile.
            event.preventDefault()
            if (query.trim() && names[0]) onChange(names[0])
          }}
        />
      </label>
      <div role="radiogroup" aria-label="Icon" className="fog mt-2 grid h-56 min-h-16 shrink auto-rows-[32px] grid-cols-9 overflow-y-auto [scrollbar-width:none]">
        {names.map((name) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={name === value}
            aria-label={name.replaceAll('-', ' ')}
            title={name.replaceAll('-', ' ')}
            className={cx('grid place-items-center rounded-lg focus-visible:-outline-offset-2', name === value ? 'bg-strong text-on-strong' : 'text-muted hover:bg-hover hover:text-text')}
            onClick={() => onChange(name)}
          >
            <ProfileIcon name={name} size={18} />
          </button>
        ))}
        {!names.length && <p className="col-span-full row-span-full grid place-items-center text-muted">No icons found</p>}
      </div>
    </>
  )
}
