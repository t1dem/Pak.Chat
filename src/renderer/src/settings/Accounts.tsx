import { type Provider, providerNames, providers } from '@shared/types'
import { ExternalLink } from 'lucide-react'
import { useEffect } from 'react'
import { AccountRow } from '../Accounts'
import { api } from '../api'
import { useStore } from '../store'
import { Button, cx } from '../ui/kit'
import { Group } from './parts'

export const Accounts = () => providers.map((provider) => <Group key={provider}><AccountCard provider={provider} /></Group>)

/** Where an account that pays for what it uses finds its numbers. Claude Code itself has limits just for plans. */
const consolePages: Record<Provider, Record<string, string>> = {
  claude: { Spending: 'https://platform.claude.com/spending/cost', Limits: 'https://platform.claude.com/spending/rate-limits' },
  chatgpt: {},
}

const resetTime = (time: number) => {
  const minutes = Math.max(0, Math.round((time - Date.now()) / 60_000))
  if (minutes < 60) return `Resets in ${minutes} min`
  if (minutes < 24 * 60) return `Resets in ${Math.floor(minutes / 60)} h ${minutes % 60} min`
  return `Resets ${new Date(time).toLocaleDateString('en', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
}

function AccountCard({ provider }: { provider: Provider }) {
  const { status, limits } = useStore((state) => state.accounts[provider])
  const hasLimits = status.state === 'signedIn' && !status.isMetered
  useEffect(() => {
    if (hasLimits) void api.refreshLimits(provider)
  }, [provider, hasLimits])
  return (
    <div data-setting={providerNames[provider]} className="p-3.5">
      <AccountRow provider={provider} />
      {status.state === 'signedIn' && status.isMetered && (
        <div className="mt-2 flex gap-1 pl-7 text-xs">
          {Object.entries(consolePages[provider]).map(([name, page]) => (
            <Button key={name} kind="quiet" className="flex items-center gap-1.5" onClick={() => window.open(page)}>
              {name}<ExternalLink size={12} />
            </Button>
          ))}
        </div>
      )}
      {hasLimits && (
        // The height of the limits is kept free, so that nothing moves when they come.
        <dl className={cx('mt-3 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-6 gap-y-3 pl-8.5 text-xs', !limits && 'min-h-[49px]')}>
          {limits?.map((limit) => {
            // The last known limit may have started anew since then.
            const isOver = limit.resetsAt !== undefined && limit.resetsAt <= Date.now()
            const left = isOver ? 100 : Math.max(0, Math.round(100 - limit.usedPercent))
            return (
              <div key={limit.label}>
                <div className="flex justify-between">
                  <dt>{limit.label}</dt>
                  <dd>{left}% left</dd>
                </div>
                <div className="my-1.5 h-1 overflow-hidden rounded-full bg-press">
                  <div className={cx('h-full rounded-full', left <= 10 ? 'bg-warning' : 'bg-muted')} style={{ width: `${left}%` }} />
                </div>
                {limit.resetsAt && !isOver && <dd className="text-muted">{resetTime(limit.resetsAt)}</dd>}
              </div>
            )
          })}
          {!limits && <p className="text-muted">Checking limits…</p>}
          {limits?.length === 0 && <p className="text-muted">Limits aren’t available right now.</p>}
        </dl>
      )}
    </div>
  )
}
