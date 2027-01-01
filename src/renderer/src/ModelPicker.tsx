import { Popover } from '@base-ui/react/popover'
import { type ModelInfo, type Provider, providerNames, providers } from '@shared/types'
import { Check, ChevronDown, ChevronUp, Search, Star } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AccountRow } from './Accounts'
import { api } from './api'
import { currentChoice, findModel, isSignedIn, useStore } from './store'
import { cx, messageField, ProviderLogo, surface } from './ui/kit'

const effortNames: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }
const keyOf = (model: ModelInfo) => `${model.provider}/${model.id}`

/** Shows the model and its reasoning level in the message field, and changes both. */
export function ModelPicker() {
  const choice = useStore(useShallow(currentChoice))
  const accounts = useStore((state) => state.accounts)
  const model = findModel({ accounts }, choice)
  const isMissing = choice && accounts[choice.provider].status.state === 'signedOut'
  const title = isMissing ? `Sign in to ${providerNames[choice.provider]}` : (model?.name ?? 'Choose a model')
  const search = useRef<HTMLInputElement>(null)
  return (
    <Popover.Root>
      <Popover.Trigger aria-label="Model and reasoning" className="flex h-7 min-w-0 items-center gap-1.5 rounded-full px-2.5 hover:bg-hover data-popup-open:bg-hover">
        {choice && <ProviderLogo provider={choice.provider} size={15} />}
        <span className="truncate">{title}</span>
        {!isMissing && model && choice?.effort && <span className="shrink-0 text-muted">{effortNames[choice.effort] ?? choice.effort}</span>}
        <ChevronDown size={13} className="text-muted" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="start" sideOffset={8} className="z-20">
          <Popover.Popup initialFocus={search} finalFocus={messageField} aria-label="Model and reasoning" className={cx(surface, 'flex h-72 max-w-(--available-width) overflow-hidden')}>
            <Panel search={search} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

const Hint = ({ children }: { children: ReactNode }) => (
  <p className="grid flex-1 place-items-center p-5 text-center text-muted">{children}</p>
)

function Panel({ search }: { search: React.RefObject<HTMLInputElement | null> }) {
  const choice = useStore(useShallow(currentChoice))
  const accounts = useStore((state) => state.accounts)
  const savedFavorites = useStore((state) => state.settings.favorites)
  const favorites = new Set(savedFavorites)
  const available = providers.filter((provider) => isSignedIn({ accounts }, provider)).flatMap((provider) => accounts[provider].models)
  const starred = available.filter((model) => favorites.has(keyOf(model)))
  const [query, setQuery] = useState('')
  /** Nothing means the favorites. */
  const [source, setSource] = useState<Provider | undefined>(starred.length ? undefined : (choice?.provider ?? 'claude'))
  const [isExpanded, setExpanded] = useState(false)

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = available.filter((model) => {
    const text = `${providerNames[model.provider]} ${model.name} ${model.id}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const isSelected = (model: ModelInfo) => choice?.provider === model.provider && choice.model === model.id
  const choose = (model: ModelInfo) => {
    const effort = model.efforts.find((item) => item === choice?.effort) ?? model.defaultEffort
    useStore.setState({ choice: { provider: model.provider, model: model.id, effort } })
  }

  const row = (model: ModelInfo) => {
    const isFavorite = favorites.has(keyOf(model))
    return (
      <div key={keyOf(model)} className="group/model flex h-8 shrink-0 items-center rounded-lg hover:bg-hover">
        <button type="button" className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg pl-2.5 text-left" onClick={() => choose(model)}>
          <ProviderLogo provider={model.provider} />
          <span className="truncate">{model.name}</span>
          {isSelected(model) && <Check size={14} strokeWidth={2.4} />}
        </button>
        <button
          type="button"
          aria-label={isFavorite ? `Remove ${model.name} from favorites` : `Add ${model.name} to favorites`}
          className={cx('grid size-8 place-items-center text-muted hover:text-text group-hover/model:opacity-100 focus-visible:opacity-100', !isFavorite && 'opacity-0')}
          onClick={() => {
            const key = keyOf(model)
            void api.updatePreferences({ favorites: isFavorite ? savedFavorites.filter((item) => item !== key) : [...savedFavorites, key] })
          }}
        >
          <Star size={14} fill={isFavorite ? 'currentColor' : 'none'} />
        </button>
      </div>
    )
  }

  const list = () => {
    if (words.length) return matches.length ? matches.map(row) : <Hint>No models found</Hint>
    if (!source) return starred.length ? starred.map(row) : <Hint>Click the star next to a model to add it here.</Hint>
    if (!isSignedIn({ accounts }, source)) return <AccountRow provider={source} />
    const { models } = accounts[source]
    if (!models.length) return <Hint>Loading models…</Hint>
    const isUpFront = (model: ModelInfo) => !model.isOlder || isSelected(model) || favorites.has(keyOf(model))
    const older = models.filter((model) => !isUpFront(model))
    return (
      <>
        {models.filter(isUpFront).map(row)}
        {older.length > 0 && (
          <button type="button" className="flex h-8 shrink-0 items-center gap-2.5 rounded-lg pl-2.5 text-muted hover:bg-hover" onClick={() => setExpanded(!isExpanded)}>
            {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            {isExpanded ? 'Hide older models' : 'Show more models'}
          </button>
        )}
        {isExpanded && older.map(row)}
      </>
    )
  }

  const model = findModel({ accounts }, choice)
  return (
    <>
      <nav className="flex w-12 flex-col items-center gap-1 border-r border-line bg-hover py-1.5">
        {[undefined, ...providers].map((item) => {
          const name = item ? providerNames[item] : 'Favorites'
          const isActive = source === item && !words.length
          return (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={isActive}
              title={name}
              className={cx('grid h-9 w-9 place-items-center rounded-lg hover:bg-hover', isActive && 'bg-press')}
              onClick={() => {
                setSource(item)
                setQuery('')
                search.current?.focus()
              }}
            >
              {item ? <ProviderLogo provider={item} size={20} /> : <Star size={18} className="text-muted" fill="currentColor" />}
            </button>
          )
        })}
      </nav>
      <div className="flex w-64 flex-col">
        <label className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3.5">
          <Search size={15} className="text-muted" />
          <input
            ref={search}
            value={query}
            placeholder="Search models"
            className="min-w-0 flex-1 bg-transparent"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && matches[0] && words.length) choose(matches[0])
            }}
          />
        </label>
        <div className="fog flex flex-1 flex-col gap-0.5 overflow-y-auto p-1.5">{list()}</div>
      </div>
      <div className="flex w-40 flex-col border-l border-line">
        <h2 className="flex h-11 shrink-0 items-center border-b border-line px-3.5 text-xs font-medium text-muted">Reasoning</h2>
        {model && choice && model.efforts.length > 0 ? (
          <div className="flex flex-col gap-0.5 p-1.5">
            {model.efforts.map((effort) => (
              <button
                key={effort}
                type="button"
                aria-pressed={choice.effort === effort}
                className="flex h-8 items-center justify-between rounded-lg px-2.5 hover:bg-hover"
                onClick={() => useStore.setState({ choice: { ...choice, effort } })}
              >
                {effortNames[effort] ?? effort}
                {choice.effort === effort && <Check size={14} strokeWidth={2.4} />}
              </button>
            ))}
          </div>
        ) : <Hint>{model ? 'This model has no reasoning settings.' : 'Choose a model to see its reasoning levels.'}</Hint>}
      </div>
    </>
  )
}
