import { type Provider, providerNames, toolNames } from '@shared/types'
import { api } from './api'
import { useStore } from './store'
import { Button, ProviderLogo, Spinner, SureButton } from './ui/kit'

const installPages: Record<Provider, string> = {
  claude: 'https://code.claude.com/docs/en/setup',
  chatgpt: 'https://github.com/openai/codex#quickstart',
}

const planName = (plan: string) => plan[0]?.toUpperCase() + plan.slice(1).replaceAll('_', ' ')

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
      case 'signedIn':
        return [status.email, status.plan && planName(status.plan)].filter(Boolean).join(' · ') || 'Signed in'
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
      case 'signedOut': return <Button kind="main" onClick={() => api.signIn(provider)}>Sign in</Button>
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
