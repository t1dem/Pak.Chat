import {
  modelSchema, providerNames, providers, toolNames, type Account, type Accounts, type ClaudeSignIn, type ModelChoice, type Provider, usageLimitSchema,
} from '@shared/types'
import { z } from 'zod'
import type { Connection } from './agents/connection'
import { isInstalled, runTool, type ToolFolders } from './agents/tool'
import type { Store } from './chat/store'
import { errorText, log } from './log'

type Options = {
  folders: ToolFolders
  connections: Record<Provider, Connection>
  store: Store
  openPage: (url: string) => void
  onChange: (accounts: Accounts) => void
  beforeSignOut: (provider: Provider) => void
}

/**
 * Sign-in and the model list of each provider. The provider's own program runs the sign-in and
 * keeps its result. This app only opens the page it asks for.
 */
export function createAccounts({ folders, connections, store, openPage, onChange, beforeSignOut }: Options) {
  const savedModels = store.value('models', z.array(modelSchema)) ?? []
  const initial = (provider: Provider): Account => ({
    status: { state: 'checking' }, models: savedModels.filter((model) => model.provider === provider),
    limits: store.value(`limits.${provider}`, z.array(usageLimitSchema)),
  })
  let accounts: Accounts = { claude: initial('claude'), chatgpt: initial('chatgpt') }
  const cancel: Partial<Record<Provider, () => void>> = {}

  const update = (provider: Provider, change: Partial<Account>) => {
    // The next account has limits of its own.
    if (change.status?.state === 'signedOut') change = { ...change, limits: undefined }
    accounts = { ...accounts, [provider]: { ...accounts[provider], ...change } }
    if (change.models) store.setValue('models', providers.flatMap((item) => accounts[item].models))
    // A request that failed, such as one cut off when the app quits, leaves the saved ones alone.
    if ('limits' in change && change.limits?.length !== 0) store.setValue(`limits.${provider}`, change.limits)
    onChange(accounts)
  }

  /** The answer takes a while, so the last one is kept and shown until then. */
  const refreshLimits = async (provider: Provider) => {
    const { status } = accounts[provider]
    if (status.state !== 'signedIn' || status.isMetered) return
    const limits = await connections[provider].limits().catch((error: unknown) => {
      log(`The limits of ${providerNames[provider]} are missing. ${errorText(error)}`)
      return []
    })
    if (accounts[provider].status.state === 'signedIn') update(provider, { limits })
  }

  const check = async (provider: Provider) => {
    const status = await connections[provider].account()
    if (!status) return update(provider, { status: { state: 'signedOut' } })
    update(provider, { status, error: undefined })
    void refreshLimits(provider)
    const models = await connections[provider].models()
    if (models.length) update(provider, { models })
  }

  const refresh = async (provider: Provider) => {
    // It ends with a check of its own.
    if (accounts[provider].status.state === 'signingIn') return
    if (!isInstalled(provider, folders)) return update(provider, { status: { state: 'notInstalled' }, error: undefined })
    if (accounts[provider].status.state !== 'signedIn') update(provider, { status: { state: 'checking' }, error: undefined })
    try {
      await check(provider)
    } catch (error) {
      log(`The account or the models of ${providerNames[provider]} are missing. ${errorText(error)}`)
      // The account is known at this point if only the model list failed.
      if (accounts[provider].status.state === 'signedIn') return
      update(provider, { status: { state: 'notInstalled' }, error: `${toolNames[provider]} doesn’t start.` })
    }
  }

  return {
    get all() {
      return accounts
    },
    refresh,
    refreshLimits,

    async signIn(provider: Provider, method?: ClaudeSignIn) {
      if (accounts[provider].status.state === 'signingIn') return
      const controller = new AbortController()
      cancel[provider] = () => controller.abort()
      update(provider, { status: { state: 'signingIn' }, error: undefined })
      const show = (page: string) => {
        update(provider, { status: { state: 'signingIn', page } })
        openPage(page)
      }
      try {
        await connections[provider].signIn(controller.signal, show, method)
      } catch (error) {
        log(`The sign-in to ${providerNames[provider]} failed. ${errorText(error)}`)
      }
      update(provider, { status: { state: 'checking' } })
      await refresh(provider)
      if (accounts[provider].status.state === 'signedOut' && !controller.signal.aborted) {
        update(provider, { error: 'Sign-in failed. Try again.' })
      }
    },
    cancelSignIn: (provider: Provider) => cancel[provider]?.(),
    openSignInPage(provider: Provider) {
      const { status } = accounts[provider]
      if (status.state === 'signingIn' && status.page) openPage(status.page)
    },
    async signOut(provider: Provider) {
      beforeSignOut(provider)
      update(provider, { status: { state: 'checking' } })
      await connections[provider].signOut()
      await refresh(provider)
    },

    async version(provider: Provider) {
      if (isInstalled(provider, folders)) return (await runTool(provider, ['--version'], folders)).match(/\d+\.\d+\S*/)?.[0]
    },

    /** The provider's fastest model, for work the user doesn't see. */
    quickChoice(choice: ModelChoice): ModelChoice {
      const { quickModel } = connections[choice.provider]
      const quick = accounts[choice.provider].models.find((model) => !model.isOlder && model.id.includes(quickModel))
      return quick ? { provider: quick.provider, model: quick.id, effort: quick.efforts[0] } : choice
    },
  }
}
