import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createSettings } from '../src/main/settings'

test('settings that hide something the app no longer hides keep their profiles', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'pak-settings-')), 'settings.json')
  const profiles = [{ id: 'mine', name: 'Work', icon: 'rocket' }]
  writeFileSync(path, JSON.stringify({ profiles, currentProfile: 'mine', isStreaming: true, hidden: ['profiles', 'emails'] }))
  expect(createSettings(path, () => {}).current).toMatchObject({ profiles, currentProfile: 'mine', isStreaming: true, hidden: ['emails'] })
})
