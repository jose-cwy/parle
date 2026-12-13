const test = require('node:test')
const assert = require('node:assert/strict')
const { resolveWindowsDistDir } = require('../../lib/parle/nextDistDir')

test('Vercel keeps the default .next directory', () => {
  assert.equal(resolveWindowsDistDir(['dev'], { VERCEL: '1' }, 'win32'), null)
})

test('NEXT_DIST_DIR override wins', () => {
  assert.equal(
    resolveWindowsDistDir(['dev'], { NEXT_DIST_DIR: '.cache/custom' }, 'win32'),
    '.cache/custom',
  )
})

test('Windows next dev does not share a cache with next build', () => {
  assert.equal(resolveWindowsDistDir(['node', 'next', 'dev'], {}, 'win32'), '.cache/next-dev')
  assert.equal(resolveWindowsDistDir(['node', 'next', 'build'], {}, 'win32'), '.cache/next-build')
  assert.equal(resolveWindowsDistDir(['node', 'next', 'start'], {}, 'win32'), '.cache/next-build')
})

test('non-Windows keeps the default distDir', () => {
  assert.equal(resolveWindowsDistDir(['dev'], {}, 'linux'), null)
})
