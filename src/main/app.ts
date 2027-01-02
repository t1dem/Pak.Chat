import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { providers, toolNames, type Arrangement, type AppEvent, type ClaudeSignIn, type Draft, type FileRef, type ModelChoice, type NewFile, type PageError, type Preferences, type Profile, type Provider, type Versions, type Workspace } from '@shared/types'
import type { PhotoBrowser } from './chat/photos'
import { createToolsServer } from './chat/tools-server'
import { platform } from './platform'
import { createInstaller } from './installer'
import { log } from './log'
import { createSettings } from './settings'
import { createSpeech } from './speech'
import { createPrices } from './usage'
import { openWorkspace, type OpenWorkspace } from './workspace'

type Options = {
  folder: string
  /** Where the programs are that come with the app for a model to use. */
  programs: string
  version: string
  emit: (event: AppEvent) => void
  openPage: (url: string) => void
  /** Whether the window is in front of the user. */
  isWindowActive: () => boolean
  onRunningChange: (isRunning: boolean) => void
  saveFile: (name: string, data: Uint8Array) => Promise<void>
  systemLanguages: string[]
  photos: PhotoBrowser
  /** Shows the log in its folder. */
  showLog: () => void
}

/** The whole app without its window. Everything in `api` can be called from the interface. */
export function createApp(options: Options) {
  const settings = createSettings(join(options.folder, 'settings.json'), (current) => options.emit({ type: 'settings', settings: current }))
  const tools = createToolsServer(options.photos)
  const speech = createSpeech(join(options.folder, 'speech'), (states) => options.emit({ type: 'speech', speech: states }))
  const installer = createInstaller({
    folder: join(options.folder, 'tools'),
    onChange: (installs) => options.emit({ type: 'installs', installs }),
    onInstalled: (provider) => workspaces.forEach(({ accounts }) => void accounts.refresh(provider)),
  })
  const prices = createPrices(join(options.folder, 'prices.json'))
  const workspaces = new Map<string, OpenWorkspace>()
  let viewed: string | undefined
  let isClosed = false

  const folder = (profileId: string) => join(options.folder, 'profiles', profileId)

  /** Chats of other profiles keep working in the background. Only the current profile reports to the window. */
  const workspace = (profileId = settings.current.currentProfile) => {
    const existing = workspaces.get(profileId)
    if (existing) return existing
    const isCurrent = () => settings.current.currentProfile === profileId
    const created = openWorkspace({
      folder: folder(profileId), programs: options.programs, ownTool: installer.path, tools, prices, openPage: options.openPage,
      followUp: () => settings.current.followUp,
      readsOtherChats: () => settings.current.readsOtherChats,
      isViewing: (chatId) => isCurrent() && viewed === chatId && options.isWindowActive(),
      emit: (event) => isCurrent() && options.emit(event),
      onRunningChange: () => options.onRunningChange([...workspaces.values()].some(({ chats }) => chats.hasRuns())),
    })
    workspaces.set(profileId, created)
    return created
  }

  /** Signs out first, so that the sign-ins don't outlive the profile. */
  const removeData = async (id: string) => {
    const { accounts, close } = workspace(id)
    await Promise.all(providers.map(async (provider) => {
      const state = () => accounts.all[provider].status.state
      // A profile that wasn't open yet doesn't know its sign-ins.
      if (state() === 'checking') await accounts.refresh(provider)
      if (state() === 'signedIn') await accounts.signOut(provider)
    }))
    if (isClosed) return
    close()
    workspaces.delete(id)
    await rm(folder(id), { recursive: true, force: true })
    settings.update({ removedProfiles: settings.current.removedProfiles.filter((item) => item !== id) })
  }

  const load = (): Workspace => {
    const { chats, accounts, lastChoice } = workspace()
    return {
      settings: settings.current, chats: chats.list(), accounts: accounts.all, lastChoice: lastChoice(), newDraft: chats.draft(undefined),
      speech: speech.states, installs: installer.states, systemLanguages: options.systemLanguages,
    }
  }

  const versions = async (): Promise<Versions> => {
    const { accounts } = workspace()
    const tools = await Promise.all(providers.map(async (provider) => [provider, await accounts.version(provider)] as const))
    return { app: options.version, tools: Object.fromEntries(tools) }
  }

  const api = {
    load,

    // Settings and profiles
    updatePreferences: (change: Partial<Preferences>) => settings.update(change),
    switchProfile(id: string) {
      if (!settings.current.profiles.some((profile) => profile.id === id)) return load()
      viewed = undefined
      settings.update({ currentProfile: id })
      return load()
    },
    createProfile(profile: Omit<Profile, 'id'>) {
      const id = randomUUID()
      viewed = undefined
      settings.update({ profiles: [...settings.current.profiles, { ...profile, id }], currentProfile: id })
      return load()
    },
    updateProfile: (profile: Profile) =>
      settings.update({ profiles: settings.current.profiles.map((item) => (item.id === profile.id ? profile : item)) }),
    /** The profile is gone at once. Signing out takes seconds and goes on without the user. */
    deleteProfile(id: string) {
      const { profiles, currentProfile, removedProfiles } = settings.current
      const rest = profiles.filter((profile) => profile.id !== id)
      const next = rest[0]
      if (!next || rest.length === profiles.length) return load()
      if (currentProfile === id) viewed = undefined
      settings.update({ profiles: rest, currentProfile: currentProfile === id ? next.id : currentProfile, removedProfiles: [...removedProfiles, id] })
      void removeData(id)
      return load()
    },

    versions,
    /** The versions go into the log last, for the one who gets it. */
    async showLog() {
      const { tools } = await versions()
      log(`Log opened. ${providers.map((provider) => `${toolNames[provider]} ${tools[provider] ?? 'not installed'}`).join(', ')}`)
      options.showLog()
    },
    reportError: ({ name, message, stack }: PageError) => log(`The window had an error. ${name}${message ? `: ${message}` : ''}\n${stack}`),

    // Accounts
    installTool: installer.install,
    cancelInstall: installer.cancel,
    signIn: (provider: Provider, method?: ClaudeSignIn) => workspace().accounts.signIn(provider, method),
    cancelSignIn: (provider: Provider) => workspace().accounts.cancelSignIn(provider),
    openSignInPage: (provider: Provider) => workspace().accounts.openSignInPage(provider),
    signOut: (provider: Provider) => workspace().accounts.signOut(provider),
    refreshAccount: (provider: Provider) => workspace().accounts.refresh(provider),
    refreshLimits: (provider: Provider) => workspace().accounts.refreshLimits(provider),
    usage: (since: number) => workspace().usage.since(since),

    // Chats
    openChat(chatId: string | undefined) {
      viewed = chatId
      const { chats } = workspace()
      if (!chatId) return { draft: chats.draft(undefined) }
      chats.markRead(chatId)
      return { view: chats.view(chatId), draft: chats.draft(chatId) }
    },
    send: (input: { chatId?: string; text: string; files: FileRef[]; choice: ModelChoice; isOpposite?: boolean }) =>
      workspace().chats.send(input),
    stop: (chatId: string) => workspace().chats.stop(chatId),
    retry: (messageId: string, choice: ModelChoice) => workspace().chats.retry(messageId, choice),
    edit: (messageId: string, input: { text: string; files: FileRef[] }, choice: ModelChoice) =>
      workspace().chats.edit(messageId, input, choice),
    activate: (messageId: string) => workspace().chats.activate(messageId),
    branch: (messageId: string) => workspace().chats.branch(messageId),
    resume: (chatId: string) => workspace().chats.resume(chatId),
    sendNow: (chatId: string, id: string) => workspace().chats.sendNow(chatId, id),
    unqueue: (chatId: string, id: string) => workspace().chats.unqueue(chatId, id),
    rename: (chatId: string, title: string) => workspace().chats.rename(chatId, title),
    setPinned: (chatId: string, pinned: boolean) => workspace().chats.setPinned(chatId, pinned),
    arrange: (arrangement: Arrangement) => workspace().chats.arrange(arrangement),
    setArchived: (chatId: string, archived: boolean) => workspace().chats.setArchived(chatId, archived),
    deleteChat: (chatId: string) => workspace().chats.delete(chatId),
    search: (query: string) => workspace().chats.search(query),
    setDraft: (chatId: string | undefined, draft: Draft | undefined) => workspace().chats.setDraft(chatId, draft),

    // Files
    addFile: (file: NewFile) => workspace().files.add(file),
    fileText: (file: FileRef) => workspace().files.text(file),
    fileOriginal: (file: FileRef) => workspace().files.original(file),
    saveFile: options.saveFile,
    convertImage: platform.convertImage,

    // Dictation
    downloadSpeech: speech.download,
    cancelSpeechDownload: speech.cancel,
    removeSpeech: speech.remove,
    readSpeech: speech.read,
    askForMicrophone: platform.askForMicrophone,
    openMicrophoneSettings: platform.openMicrophoneSettings,
  }

  // The app was closed before these were done.
  for (const id of settings.current.removedProfiles) void removeData(id)

  return {
    api,
    settings,
    /** Not in `api`, because the interface must not read files by their path. */
    keepFile: (name: string, source: string | Uint8Array) => workspace().files.keep(name, source),
    filePath: (id: string, name: string) => workspace().files.path(id, name),
    /** The user is back at the window, so the open chat counts as read. */
    markRead: () => viewed && workspace().chats.markRead(viewed),
    close() {
      isClosed = true
      for (const { close } of workspaces.values()) close()
      tools.close()
      speech.close()
      installer.close()
      settings.flush()
    },
  }
}

export type Api = ReturnType<typeof createApp>['api']
