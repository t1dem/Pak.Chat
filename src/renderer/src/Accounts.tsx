import { Menu } from '@base-ui/react/menu'
import { type ClaudeSignIn, type Provider, providerNames, toolNames } from '@shared/types'
import { ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from './api'
import { isHidden, useStore } from './store'
import { Button, cx, menuItem, MenuPopup, ProviderLogo, Spinner, SureButton } from './ui/kit'

const makers: Record<Provider, string> = { claude: 'Anthropic', chatgpt: 'OpenAI' }

const claudeSignIns: { method: ClaudeSignIn; name: string; detail: string }[] = [
  { method: 'claudeai', name: 'Claude subscription', detail: 'Use a Pro, Max, Team or Enterprise plan.' },
  { method: 'console', name: 'Anthropic Console', detail: 'Pay for what you use, at API prices.' },
  { method: 'sso', name: 'Single sign-on', detail: 'Use the SSO of your organization.' },
]

const ClaudeSignInMenu = () => (
  <Menu.Root>
    <Menu.Trigger render={<Button kind="main" className="flex items-center gap-1 pr-2" />}>Sign in<ChevronDown size={14} /></Menu.Trigger>
    <MenuPopup align="end">
      {claudeSignIns.map(({ method, name, detail }) => (
        <Menu.Item key={method} className={cx(menuItem, 'h-auto py-1.5')} onClick={() => api.signIn('claude', method)}>
          <span>
            <span className="block font-medium">{name}</span>
            <span className="block text-xs text-muted">{detail}</span>
          </span>
        </Menu.Item>
      ))}
    </MenuPopup>
  </Menu.Root>
)

const megabytes = (size: number) => Math.round(size / 1e6)

const planName = (plan: string) => plan[0]?.toUpperCase() + plan.slice(1).replaceAll('_', ' ')

const letters = 'abcdefghjkmnpqrstuvwxyz'

/**
 * Blurred until it is clicked, so that it doesn't end up in a stream or a screenshot. Blurred letters can be worked
 * out, so the ones below the blur are random.
 */
function Email({ email }: { email: string }) {
  const isPrivate = useStore(isHidden('emails'))
  const [isShown, setShown] = useState(false)
  const [hidden] = useState(() => email.replace(/[^@.]/g, () => letters[Math.floor(Math.random() * letters.length)] ?? ''))
  if (!isPrivate) return email
  const label = isShown ? 'Hide email' : 'Show email'
  return (
    <button type="button" title={label} aria-label={label} className="max-w-full rounded-sm text-left break-words hover:text-text" onClick={() => setShown(!isShown)}>
      {isShown ? email : <span className="blur-[4px] select-none">{hidden}</span>}
    </button>
  )
}

/** One provider: who is signed in, or what it takes to sign in. */
export function AccountRow({ provider }: { provider: Provider }) {
  const { status, error } = useStore((state) => state.accounts[provider])
  const install = useStore((state) => state.installs[provider])
  const name = providerNames[provider]
  const tool = toolNames[provider]
  const isMissing = status.state === 'notInstalled'

  // The user may have installed it in the terminal.
  useEffect(() => {
    if (!isMissing) return
    const check = () => void api.refreshAccount(provider)
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [isMissing, provider])

  const detail = () => {
    if (isMissing && install?.state === 'loading') {
      const { received, size } = install
      if (!size) return `Installing ${tool}…`
      return (
        <span className="relative block tabular-nums">
          Installing {tool} · {megabytes(received)} of {megabytes(size)} MB
          {/* Below the line without a height of its own, so that the rows stay where they are. */}
          <span className="absolute inset-x-0 top-full mt-1 h-1 overflow-hidden rounded-full bg-press">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${(received / size) * 100}%` }} />
          </span>
        </span>
      )
    }
    if (isMissing && install?.state === 'failed') {
      return <span className="text-warning">{install.isFull ? `There isn’t enough free space for ${tool}.` : `${tool} couldn’t be downloaded. Check your connection.`}</span>
    }
    switch (status.state) {
      case 'checking': return 'Checking…'
      case 'notInstalled': return error ? <span className="text-warning">{error}</span> : `Needs ${tool}, a program by ${makers[provider]}.`
      case 'signedOut': return error ? <span className="text-warning">{error}</span> : 'Not signed in'
      case 'signingIn': return status.page ? 'Finish in your browser.' : 'Opening your browser…'
      case 'signedIn': {
        const plan = status.isMetered ? 'API billing' : status.plan && planName(status.plan)
        if (!status.email) return plan || 'Signed in'
        return <><Email key={status.email} email={status.email} />{plan && ` · ${plan}`}</>
      }
    }
  }

  const actions = () => {
    switch (status.state) {
      case 'checking': return <Spinner size={16} />
      case 'notInstalled':
        if (install?.state === 'loading') return <Button onClick={() => api.cancelInstall(provider)}>Cancel</Button>
        return <Button kind="main" onClick={() => api.installTool(provider)}>{install ? 'Try again' : error ? 'Install again' : 'Install'}</Button>
      case 'signedOut':
        if (provider === 'claude') return <ClaudeSignInMenu />
        return <Button kind="main" onClick={() => api.signIn(provider)}>Sign in</Button>
      case 'signingIn':
        return (
          <>
            <Button onClick={() => api.cancelSignIn(provider)}>Cancel</Button>
            {status.page && <Button onClick={() => api.openSignInPage(provider)}>Open page again</Button>}
          </>
        )
      case 'signedIn':
        return <SureButton className="min-w-18" onSure={() => api.signOut(provider)}>Sign out</SureButton>
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
      <ProviderLogo provider={provider} size={22} />
      <div className="min-w-32 flex-1">
        <div className="font-medium">{name}</div>
        <div className="text-xs break-words text-muted">{detail()}</div>
      </div>
      <div className="flex gap-1.5">{actions()}</div>
    </div>
  )
}
