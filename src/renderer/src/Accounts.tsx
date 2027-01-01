import { Menu } from '@base-ui/react/menu'
import { type ClaudeSignIn, type Provider, providerNames, toolNames } from '@shared/types'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { api } from './api'
import { isHidden, useStore } from './store'
import { Button, cx, menuItem, MenuPopup, ProviderLogo, Spinner, SureButton } from './ui/kit'

const installPages: Record<Provider, string> = {
  claude: 'https://code.claude.com/docs/en/setup',
  chatgpt: 'https://github.com/openai/codex#quickstart',
}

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
  const name = providerNames[provider]

  const detail = () => {
    switch (status.state) {
      case 'checking': return 'Checking…'
      case 'notInstalled': return `Needs ${toolNames[provider]}, which is not installed.`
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
        return (
          <>
            <Button onClick={() => api.refreshAccount(provider)}>Check again</Button>
            <Button kind="main" onClick={() => window.open(installPages[provider])}>How to install</Button>
          </>
        )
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
