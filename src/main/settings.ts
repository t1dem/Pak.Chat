import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { settingsSchema, type Settings } from '@shared/types'
import { errorText, log } from './log'

/** Settings of the whole app, kept in one readable file. */
export function createSettings(path: string, onChange: (settings: Settings) => void) {
  const read = () => {
    try {
      return settingsSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
    } catch (error) {
      const isFirstStart = error instanceof Error && 'code' in error && error.code === 'ENOENT'
      if (!isFirstStart) log(`The settings couldn’t be read and start anew. ${errorText(error)}`)
      const id = randomUUID()
      return settingsSchema.parse({ profiles: [{ id, name: 'Personal' }], currentProfile: id })
    }
  }
  let settings = read()
  let timer: NodeJS.Timeout | undefined

  const save = () => {
    clearTimeout(timer)
    timer = undefined
    // A crash in the middle of writing must not leave half a file.
    writeFileSync(`${path}.new`, JSON.stringify(settings, null, 2))
    renameSync(`${path}.new`, path)
  }
  save()

  return {
    get current() {
      return settings
    },
    update(change: Partial<Settings>) {
      settings = settingsSchema.parse({ ...settings, ...change })
      timer ??= setTimeout(save, 300)
      onChange(settings)
    },
    flush: () => timer && save(),
  }
}

export type SettingsFile = ReturnType<typeof createSettings>
