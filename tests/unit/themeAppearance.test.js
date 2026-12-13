import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveTheme, THEMES, DEFAULT_THEME } from '../../lib/theme.js'

test('new users resolve to dark unless an explicit preference is stored', () => {
  assert.equal(DEFAULT_THEME, THEMES.DARK)
  assert.equal(resolveTheme(undefined), THEMES.DARK)
  assert.equal(resolveTheme(THEMES.LIGHT), THEMES.LIGHT)
  assert.equal(resolveTheme(THEMES.DARK), THEMES.DARK)
})

test('system appearance follows the current color-scheme query', () => {
  const original = global.window
  global.window = {
    matchMedia: (query) => ({
      matches: String(query).includes('light'),
    }),
  }
  assert.equal(resolveTheme(THEMES.SYSTEM), THEMES.LIGHT)
  global.window = original
})
