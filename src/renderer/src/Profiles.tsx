import { Popover } from '@base-ui/react/popover'
import type { Profile } from '@shared/types'
import { ChevronLeft, ChevronRight, type LucideIcon, UserRoundPlus } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from './api'
import { IconPicker, ProfileIcon } from './ProfileIcon'
import { createProfile, deleteProfile, switchProfile, useStore } from './store'
import { Button, cx, IconButton, messageField, SureButton, surface } from './ui/kit'

/** An icon with the space after it. */
const step = 30
const arrowWidth = 16

/** All profiles in a row at the bottom of the sidebar. The ones that don't fit are behind the arrows. */
export function ProfileBar({ children }: { children: ReactNode }) {
  const profiles = useStore((state) => state.settings.profiles)
  const currentId = useStore((state) => state.settings.currentProfile)
  const isStreaming = useStore((state) => state.settings.isStreaming)
  const [isOpen, setOpen] = useState(false)
  const [edited, setEdited] = useState<'new' | Profile['id']>('new')
  const [width, setWidth] = useState(0)
  const [wanted, setWanted] = useState(0)
  const bar = useRef<HTMLDivElement>(null)
  const buttons = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)

  const fits = (space: number) => Math.max(1, Math.floor((space + 2) / step))
  const hasArrows = profiles.length > fits(width)
  const count = hasArrows ? fits(width - 2 * arrowWidth) : profiles.length
  const first = Math.max(0, Math.min(wanted, profiles.length - count))
  const current = profiles.findIndex((profile) => profile.id === currentId)

  useLayoutEffect(() => {
    const element = strip.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    setWidth(element.clientWidth)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  // The current profile comes into view when it changes, also after a swipe.
  useEffect(() => setWanted((first) => Math.max(current - count + 1, Math.min(first, current))), [current, count])

  const edit = (id: string) => {
    setOpen(!isOpen || edited !== id)
    setEdited(id)
  }
  const arrow = (Icon: LucideIcon, label: string, next: number) => (
    <button
      type="button"
      aria-label={label}
      className={cx('grid h-7 shrink-0 place-items-center text-muted hover:text-text', (next < 0 || next > profiles.length - count) && 'invisible')}
      style={{ width: arrowWidth }}
      onClick={() => setWanted(next)}
    >
      <Icon size={14} strokeWidth={2.2} />
    </button>
  )

  return (
    <div ref={bar} className="flex h-8 items-center gap-0.5 px-0.5">
      <div ref={buttons} className="flex min-w-0 flex-1 items-center gap-0.5">
        <div ref={strip} className="flex min-w-0 flex-1 items-center">
          {hasArrows && arrow(ChevronLeft, 'Previous profiles', first - 1)}
          <div className="overflow-clip rounded-lg" style={{ width: count * step - 2 }}>
            <div className="flex gap-0.5 transition-transform duration-180 ease-out" style={{ transform: `translateX(${-first * step}px)` }}>
              {profiles.map((profile, index) => (
                <IconButton
                  key={profile.id}
                  icon={<ProfileIcon name={profile.icon} />}
                  label={isStreaming ? 'Profile' : profile.name}
                  aria-current={profile.id === currentId || undefined}
                  tabIndex={index < first || index >= first + count ? -1 : undefined}
                  className="focus-visible:-outline-offset-2 aria-[current]:bg-press! aria-[current]:text-text!"
                  onClick={() => {
                    if (profile.id === currentId) return edit(profile.id)
                    setOpen(false)
                    void switchProfile(profile.id)
                    messageField()?.focus()
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    edit(profile.id)
                  }}
                />
              ))}
            </div>
          </div>
          {hasArrows && arrow(ChevronRight, 'Next profiles', first + 1)}
        </div>
        <IconButton icon={UserRoundPlus} label="New profile" onClick={() => edit('new')} />
      </div>
      {children}
      <Popover.Root
        open={isOpen}
        onOpenChange={(open, { event }) => {
          // These buttons decide for themselves what a click on them does to the window.
          const goal = event instanceof FocusEvent ? event.relatedTarget : event.target
          const button = goal instanceof Element && goal.closest('button')
          if (button && buttons.current?.contains(button)) return
          setOpen(open)
        }}
      >
        <Popover.Portal>
          <Popover.Positioner
            anchor={bar}
            side="top"
            align="start"
            sideOffset={4}
            collisionAvoidance={{ side: 'none', align: 'none', fallbackAxisSide: 'none' }}
            className="z-20"
          >
            <Popover.Popup
              aria-label={edited === 'new' ? 'New profile' : 'Edit profile'}
              finalFocus={messageField}
              className={cx(surface, 'flex max-h-(--available-height) w-80 max-w-(--available-width) origin-bottom-left flex-col p-3 transition-[opacity,scale] duration-120 ease-out data-ending-style:scale-98 data-ending-style:opacity-0')}
            >
              <ProfileEditor key={edited} profile={profiles.find((profile) => profile.id === edited)} profiles={profiles} onClose={() => setOpen(false)} />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}

/** Changes a profile, or creates one if there is none yet. */
export function ProfileEditor({ profile, profiles, onClose, hasCancel }: {
  profile?: Profile
  profiles: Profile[]
  onClose: () => void
  /** For a place that a click beside the form doesn't close. */
  hasCancel?: boolean
}) {
  const [name, setName] = useState(profile?.name ?? '')
  // A new profile should look different from the ones there are.
  const unused = ['briefcase-business', 'house', 'graduation-cap', 'rocket'].find((name) => !profiles.some((item) => item.icon === name))
  const [icon, setIcon] = useState(profile?.icon ?? unused ?? 'star')
  const save = () => {
    if (!name.trim()) return
    onClose()
    if (profile) void api.updateProfile({ ...profile, name: name.trim(), icon })
    else void createProfile({ name: name.trim(), icon })
  }
  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <label className="flex h-8 shrink-0 items-center gap-2 rounded-lg bg-hover px-2.5">
        <ProfileIcon name={icon} />
        <input autoFocus value={name} maxLength={40} placeholder="Profile name" className="min-w-0 flex-1 bg-transparent select-text" onChange={(event) => setName(event.target.value)} />
      </label>
      <IconPicker value={icon} onChange={setIcon} />
      <div className="mt-3 flex shrink-0 justify-end gap-1.5">
        {profile && profiles.length > 1 && (
          <SureButton
            className="mr-auto min-w-16"
            onSure={() => {
              onClose()
              void deleteProfile(profile.id)
            }}
          >
            Delete
          </SureButton>
        )}
        {hasCancel && <Button onClick={onClose}>Cancel</Button>}
        <Button type="submit" kind="main" disabled={!name.trim()}>{profile ? 'Save' : 'Create'}</Button>
      </div>
    </form>
  )
}

/** Changes the profile with a two-finger swipe over the sidebar. */
export function useProfileSwipe(area: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = area.current
    let x = 0
    let y = 0
    let isDone = false
    let last = 0
    const track = (event: WheelEvent) => {
      if (event.ctrlKey) return
      // The browser doesn't say where a swipe begins, but there is a pause before it.
      if (event.timeStamp - last > 120) {
        x = 0
        y = 0
        isDone = false
      }
      last = event.timeStamp
      x += event.deltaX
      y += event.deltaY
      // One swipe moves one profile, and scrolling the list at a slant moves none.
      if (isDone || Math.abs(x) < 50 || Math.abs(x) < 2 * Math.abs(y)) return
      isDone = true
      const { profiles, currentProfile } = useStore.getState().settings
      const next = profiles[profiles.findIndex((profile) => profile.id === currentProfile) + Math.sign(x)]
      if (next) void switchProfile(next.id)
    }
    element?.addEventListener('wheel', track, { passive: true })
    return () => element?.removeEventListener('wheel', track)
  }, [area])
}
