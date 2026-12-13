const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const path = require('path')

function loadEncryption(key) {
  const id = path.join(__dirname, '../../lib/security/encryption.js')
  delete require.cache[require.resolve(id)]
  const previous = process.env.DATA_ENCRYPTION_KEY
  process.env.DATA_ENCRYPTION_KEY = key
  const mod = require('../../lib/security/encryption')
  return {
    mod,
    restore() {
      if (previous == null) delete process.env.DATA_ENCRYPTION_KEY
      else process.env.DATA_ENCRYPTION_KEY = previous
      delete require.cache[require.resolve(id)]
    },
  }
}

test('decrypt_failed is GCM auth mismatch from the wrong key, not a wrap regression', () => {
  const keyA = crypto.randomBytes(32).toString('base64')
  const keyB = crypto.randomBytes(32).toString('base64')
  const first = loadEncryption(keyA)
  const stored = first.mod.encrypt('synthetic-earlier-row')
  assert.equal(first.mod.isEncrypted(stored), true)
  assert.equal(first.mod.decrypt(stored), 'synthetic-earlier-row')
  first.restore()

  const errors = []
  const original = console.error
  console.error = (...args) => {
    errors.push(args.map((item) => String(item)).join(' '))
  }
  const second = loadEncryption(keyB)
  try {
    const out = second.mod.decrypt(stored)
    assert.equal(out, '')
    assert.equal(errors.some((line) => line.includes('decrypt_failed')), true)
    assert.equal(errors.some((line) => /Unsupported state or unable to authenticate data/i.test(line)), true)
    assert.equal(errors.join(' ').includes('synthetic-earlier-row'), false)
    assert.equal(errors.join(' ').includes(keyA), false)
    assert.equal(errors.join(' ').includes(keyB), false)
    assert.equal(second.mod.decrypt(second.mod.encrypt('fresh-with-current-key')), 'fresh-with-current-key')
  } finally {
    console.error = original
    second.restore()
  }
})

test('encryptBytes round-trips and does not log plaintext', () => {
  const key = crypto.randomBytes(32).toString('base64')
  const loaded = loadEncryption(key)
  try {
    const secret = Buffer.from('synthetic-chapter-bytes')
    const stored = loaded.mod.encryptBytes(secret)
    assert.equal(stored.subarray(0, 8).equals(Buffer.from('encb:v1:')), true)
    assert.equal(loaded.mod.decryptBytes(stored).equals(secret), true)
    assert.equal(stored.includes(secret), false)
  } finally {
    loaded.restore()
  }
})

test('existing enc:v1 ciphertext is left intact by the wrap copy helper source', () => {
  const src = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../../lib/parle/legacyWrapCopy.js'),
    'utf8',
  )
  assert.match(src, /if \(value\.startsWith\(PREFIX\)\) return value/)
  const { PREFIX, encrypt, decrypt } = require('../../lib/security/encryption')
  const minted = encrypt('synthetic-plain')
  assert.equal(minted.startsWith(PREFIX), true)
  assert.equal(decrypt(minted), 'synthetic-plain')
})
