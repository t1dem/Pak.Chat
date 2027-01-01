import { expect, test } from 'vitest'
import { findIcons, iconNames, iconNode } from '../src/renderer/src/profile-icons'

test('icons are found by name and by meaning', () => {
  expect(findIcons('')).toEqual(iconNames)
  expect(findIcons('guitar')).toEqual(['guitar'])
  expect(findIcons('work')).toContain('briefcase-business')
  expect(findIcons('home')).toContain('house')
  expect(findIcons('qqqq')).toEqual([])
  expect(iconNode('gone')).toBe(iconNode('user-round'))
})
