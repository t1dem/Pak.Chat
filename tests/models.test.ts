import { expect, test } from 'vitest'
import { readClaudeModels } from '../src/main/agents/claude-connection'

test('Claude models have their version in the name with every kind of account', () => {
  const names = (models: { displayName: string; resolvedModel?: string }[]) =>
    readClaudeModels({ models: models.map((model) => ({ value: model.displayName, ...model })) }).map((model) => model.name)
  expect(names([
    { displayName: 'Opus', resolvedModel: 'claude-opus-5-6' },
    { displayName: 'Opus 5.6', resolvedModel: 'claude-opus-5-6' },
    { displayName: 'Sonnet', resolvedModel: 'claude-sonnet-5' },
    { displayName: 'Sonnet', resolvedModel: 'claude-sonnet-5-20270101' },
    { displayName: 'Haiku', resolvedModel: 'claude-haiku-4-5-20251001' },
    { displayName: 'Opus' },
  ])).toEqual(['Opus 5.6', 'Opus 5.6', 'Sonnet 5', 'Sonnet 5', 'Haiku 4.5', 'Opus'])
})
