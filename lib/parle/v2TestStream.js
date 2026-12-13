function abortError() {
  const error = new Error('aborted')
  error.name = 'AbortError'
  error.code = 'ABORT_ERR'
  return error
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(abortError())
      },
      { once: true },
    )
  })
}

function providerError(status, code) {
  const error = new Error(code)
  error.status = status
  error.providerCode = code
  return error
}

function v2TestStreamFn(kind = 'ok') {
  if (kind === 'fail' || kind === 'fail500') {
    return async function* failStub() {
      throw providerError(500, 'provider_down')
    }
  }
  if (kind === 'fail401') {
    return async function* fail401Stub() {
      throw providerError(401, 'unauthorized')
    }
  }
  if (kind === 'fail429') {
    return async function* fail429Stub() {
      throw providerError(429, 'rate_limited')
    }
  }
  if (kind === 'fail503') {
    return async function* fail503Stub() {
      throw providerError(503, 'unavailable')
    }
  }
  if (kind === 'empty') {
    return async function* emptyStub() {}
  }
  if (kind === 'partial') {
    return async function* partialStub({ signal } = {}) {
      yield 'partial-token'
      await wait(20, signal)
      throw providerError(503, 'unavailable')
    }
  }
  if (kind === 'timeout') {
    return async function* timeoutStub({ signal } = {}) {
      await wait(80, signal)
      const error = new Error('ETIMEDOUT')
      error.code = 'ETIMEDOUT'
      throw error
    }
  }
  if (kind === 'hang') {
    return async function* hangStub({ signal } = {}) {
      await new Promise((_, reject) => {
        if (signal?.aborted) {
          reject(abortError())
          return
        }
        signal?.addEventListener(
          'abort',
          () => {
            reject(abortError())
          },
          { once: true },
        )
      })
    }
  }
  if (kind === 'drip') {
    return async function* dripStub({ signal } = {}) {
      yield '…'
      await wait(2500, signal)
      yield 'stub-ok'
    }
  }
  if (kind === 'slow') {
    return async function* slowStub() {
      await new Promise((resolve) => setTimeout(resolve, 400))
      yield 'stub-slow'
    }
  }
  return async function* okStub() {
    yield 'stub-ok'
  }
}

function resolveV2StreamFn(req, env = process.env) {
  if (String(env.NODE_ENV || '') === 'production') return undefined
  const header = req?.headers?.['x-parle-v2-stub'] || req?.headers?.['X-Parle-V2-Stub']
  const kind = String(header || req?.body?.testStub || '').trim()
  if (env.PARLE_V2_TEST_STUB === '1') return v2TestStreamFn(kind || 'ok')
  if (env.PARLE_SYNTHETIC_LOCAL === '1' && kind) return v2TestStreamFn(kind)
  return undefined
}

module.exports = {
  v2TestStreamFn,
  resolveV2StreamFn,
}
