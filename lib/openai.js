const DEFAULT_STREAM_TIMEOUT_MS = 60_000
const DEFAULT_COMPLETE_TIMEOUT_MS = 30_000

function isAbortError(error) {
  const name = String(error?.name || '')
  const code = String(error?.code || '')
  return name === 'AbortError' || code === 'ABORT_ERR'
}

function parseTimeoutMs(raw, fallback) {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 1_000 || n > 120_000) return fallback
  return Math.floor(n)
}

function streamTimeoutMs(env = process.env) {
  return parseTimeoutMs(env.OPENAI_STREAM_TIMEOUT_MS, DEFAULT_STREAM_TIMEOUT_MS)
}

function completeTimeoutMs(env = process.env) {
  return parseTimeoutMs(env.OPENAI_COMPLETE_TIMEOUT_MS, DEFAULT_COMPLETE_TIMEOUT_MS)
}

function combineAbortSignals(signals) {
  const live = (signals || []).filter(Boolean)
  if (!live.length) return undefined
  const controller = new AbortController()
  const onAbort = () => {
    if (!controller.signal.aborted) controller.abort()
  }
  for (const signal of live) {
    if (signal.aborted) {
      onAbort()
      return controller.signal
    }
    signal.addEventListener('abort', onAbort, { once: true })
  }
  return controller.signal
}

function abortError(message = 'The operation was aborted') {
  const err = new Error(message)
  err.name = 'AbortError'
  err.code = 'ABORT_ERR'
  return err
}

function redactSecrets(value) {
  return String(value || '')
    .replace(/sk-[a-zA-Z0-9_-]{8,}/g, 'sk-redacted')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
}

function apiKeyStatus(apiKey = process.env.OPENAI_API_KEY) {
  const value = String(apiKey || '')
  if (!value) return 'missing'
  if (/dummy|placeholder|not-used|sk-not/i.test(value)) return 'placeholder'
  return 'present'
}

function readLocalEnvValue(name) {
  if (process.env.NODE_ENV === 'production') return null
  try {
    const fs = require('fs')
    const path = require('path')
    const file = path.join(process.cwd(), '.env.local')
    if (!fs.existsSync(file)) return null
    const prefix = `${name}=`
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (!line.startsWith(prefix)) continue
      let value = line.slice(prefix.length).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1)
      }
      return value
    }
  } catch {
    return null
  }
  return null
}

function paidProviderAllowed(env = process.env) {
  return env.NODE_ENV === 'production' || env.PARLE_ALLOW_PAID_PROVIDER === '1'
}

function resolveApiKey() {
  const envKey = process.env.OPENAI_API_KEY
  const localKey = paidProviderAllowed() ? null : readLocalEnvValue('OPENAI_API_KEY')
  if (!paidProviderAllowed()) {
    if (envKey && localKey && envKey === localKey) return ''
    if (apiKeyStatus(envKey) === 'placeholder') return envKey
    return envKey || ''
  }
  if (apiKeyStatus(envKey) === 'present') return envKey
  const authorizedLocal = readLocalEnvValue('OPENAI_API_KEY')
  if (apiKeyStatus(authorizedLocal) === 'present') return authorizedLocal
  return envKey || ''
}

function isTimeoutAbort(error, signal) {
  const reason = signal?.reason
  return (
    error?.name === 'TimeoutError' ||
    error?.code === 'TIMEOUT' ||
    reason?.name === 'TimeoutError' ||
    /timeout/i.test(String(reason?.message || error?.message || ''))
  )
}

function providerErrorFromResponse(status, bodyText) {
  const text = redactSecrets(bodyText).slice(0, 300)
  let code = null
  try {
    const parsed = JSON.parse(bodyText)
    code = parsed?.error?.code || parsed?.error?.type || null
  } catch {
    /* ignore */
  }
  const err = new Error(`OpenAI error ${status}: ${text}`)
  err.status = status
  err.providerCode = code
  err.providerBodyPreview = text
  return err
}

function logProviderEvent(fields) {
  const payload = {
    ...fields,
    keyStatus: apiKeyStatus(resolveApiKey()),
    model: fields.model || resolveModel([], null),
  }
  if (process.env.NODE_ENV === 'development') {
    console.log('[parle provider]', payload)
    return
  }
  console.log('[parle provider]', {
    event: payload.event,
    requestId: payload.requestId || null,
    endpoint: payload.endpoint || null,
    modeId: payload.modeId || null,
    model: payload.model,
    status: payload.status || null,
    providerCode: payload.providerCode || null,
    keyStatus: payload.keyStatus,
    hasTokens: payload.hasTokens,
    ttfbMs: payload.ttfbMs,
    durationMs: payload.durationMs,
  })
}

function resolveModel(messages, model) {
  const hasVision = (messages || []).some((m) => Array.isArray(m.content))
  return (
    model ||
    (hasVision ? process.env.OPENAI_VISION_MODEL : process.env.OPENAI_MODEL) ||
    'gpt-6-luna'
  )
}

function isGpt6Luna(model) {
  return String(model || '')
    .toLowerCase()
    .startsWith('gpt-6-luna')
}

function accountedUsage(usage) {
  const prompt = Number(usage?.prompt_tokens) || 0
  const completion = Number(usage?.completion_tokens) || 0
  const reasoning = Number(usage?.completion_tokens_details?.reasoning_tokens) || 0
  const cached = Number(usage?.prompt_tokens_details?.cached_tokens) || 0
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: Number(usage?.total_tokens) || prompt + completion,
    reasoning_tokens: reasoning,
    cached_tokens: cached,
  }
}

function providerUsageFromChunk(usage) {
  if (!usage || typeof usage !== 'object') return null
  if (
    usage.prompt_tokens == null
    && usage.completion_tokens == null
    && usage.total_tokens == null
  ) {
    return null
  }
  return accountedUsage(usage)
}

function classifyStreamPayload(parsed) {
  const delta = parsed?.choices?.[0]?.delta?.content
  return {
    delta: typeof delta === 'string' ? delta : '',
    usage: parsed?.usage || null,
    model: parsed?.model || null,
    id: parsed?.id || null,
  }
}

function buildChatCompletionsBody({
  model,
  messages,
  temperature,
  stream = false,
  reasoningEffort,
} = {}) {
  const body = { model, messages }
  if (stream) {
    body.stream = true
    body.stream_options = { include_usage: true }
  }
  const luna = isGpt6Luna(model)
  const effort = reasoningEffort || (luna ? 'none' : null)
  if (effort) body.reasoning_effort = effort
  const temperatureAllowed = !luna || effort === 'none'
  if (temperatureAllowed && temperature != null) body.temperature = temperature
  return body
}

function p38bDurableBudget() {
  const ledgerPath = String(process.env.PARLE_P38B_LEDGER_PATH || '').trim()
  if (!ledgerPath) return null
  const { createDurableBudget } = require('./parle/eval/p33g2/attemptLedger')
  return createDurableBudget({
    ledgerPath,
    maxCalls: Number(process.env.PARLE_P38B_MAX_CALLS || 25),
    maxUsd: Number(process.env.PARLE_P38B_MAX_USD || 1),
    model: 'gpt-4o-mini',
  })
}

async function openaiChatComplete({
  messages,
  model,
  temperature = 0.7,
  returnMeta = false,
  signal,
} = {}) {
  const budget = p38bDurableBudget()
  if (budget) {
    const meta = await budget.runProvider(
      () =>
        openaiChatCompleteUnmetered({
          messages,
          model,
          temperature,
          returnMeta: true,
          signal,
        }),
      { kind: 'complete', model: model || process.env.PARLE_CONSERVATIVE_EXTRACT_MODEL || 'gpt-4o-mini' },
    )
    return returnMeta ? meta : meta.content
  }
  return openaiChatCompleteUnmetered({ messages, model, temperature, returnMeta, signal })
}

async function openaiChatCompleteUnmetered({
  messages,
  model,
  temperature = 0.7,
  returnMeta = false,
  signal,
} = {}) {
  const apiKey = resolveApiKey()
  if (!apiKey || apiKeyStatus(apiKey) !== 'present') {
    const err = new Error('OPENAI_API_KEY is not set')
    err.code = 'missing_api_key'
    throw err
  }

  const resolvedModel = resolveModel(messages, model)
  const combined = combineAbortSignals([
    signal,
    AbortSignal.timeout(completeTimeoutMs()),
  ])

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(
      buildChatCompletionsBody({
        model: resolvedModel,
        messages,
        temperature,
      }),
    ),
    signal: combined,
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw providerErrorFromResponse(res.status, text)
  }

  const data = await res.json()
  const content = String(data?.choices?.[0]?.message?.content || '').trim()
  if (returnMeta) {
    return {
      content,
      usage: accountedUsage(data.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }),
      model: data.model || resolvedModel,
    }
  }
  return content
}

async function* openaiChatStream({ messages, model, temperature = 0.7, signal, requestId = null } = {}) {
  const budget = p38bDurableBudget()
  if (!budget) {
    yield* openaiChatStreamUnmetered({ messages, model, temperature, signal, requestId })
    return
  }
  const reserved = budget.reserveAttempt({
    kind: 'stream',
    model: model || process.env.OPENAI_MODEL || 'gpt-6-luna',
  })
  try {
    let lastUsage = null
    let preview = ''
    for await (const chunk of openaiChatStreamUnmetered({ messages, model, temperature, signal, requestId })) {
      if (chunk?.usage) lastUsage = chunk.usage
      if (chunk?.type === 'meta' && chunk.usage) lastUsage = chunk.usage
      if (chunk?.type === 'delta') preview += chunk.text || ''
      else if (typeof chunk === 'string') preview += chunk
      yield chunk
    }
    budget.completeAttempt(reserved.seq, { ok: true, usage: lastUsage, content: preview })
  } catch (error) {
    budget.completeAttempt(reserved.seq, { ok: false, errorMessage: error.message })
    throw error
  }
}

async function* openaiChatStreamUnmetered({ messages, model, temperature = 0.7, signal, requestId = null } = {}) {
  const apiKey = resolveApiKey()
  if (!apiKey || apiKeyStatus(apiKey) !== 'present') {
    const err = new Error('OPENAI_API_KEY is not set')
    err.code = 'missing_api_key'
    throw err
  }

  const resolvedModel = resolveModel(messages, model)
  const combined = combineAbortSignals([
    signal,
    AbortSignal.timeout(streamTimeoutMs()),
  ])
  const started = Date.now()
  logProviderEvent({
    event: 'stream_start',
    requestId,
    model: resolvedModel,
    messageCount: Array.isArray(messages) ? messages.length : 0,
  })

  let res
  try {
    res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        buildChatCompletionsBody({
          model: resolvedModel,
          messages,
          temperature,
          stream: true,
        }),
      ),
      signal: combined,
    })
  } catch (error) {
    if (isTimeoutAbort(error, combined)) {
      const timeoutErr = new Error('provider_timeout')
      timeoutErr.code = 'timeout'
      timeoutErr.status = 408
      logProviderEvent({
        event: 'stream_error',
        requestId,
        model: resolvedModel,
        status: 408,
        providerCode: 'timeout',
        durationMs: Date.now() - started,
      })
      throw timeoutErr
    }
    throw error
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    const err = providerErrorFromResponse(res.status, text)
    logProviderEvent({
      event: 'stream_error',
      requestId,
      model: resolvedModel,
      status: res.status,
      providerCode: err.providerCode,
      durationMs: Date.now() - started,
    })
    throw err
  }

  if (!res.body) {
    throw new Error('OpenAI stream body missing')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let lastUsage = null
  let lastModel = resolvedModel
  let lastProviderId = null
  let emittedMeta = false

  const metaChunk = () => {
    emittedMeta = true
    return {
      type: 'meta',
      usage: lastUsage,
      model: lastModel,
      providerRequestId: lastProviderId,
    }
  }

  try {
    while (true) {
      if (combined?.aborted) {
        throw abortError()
      }

      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue
        const data = trimmed.slice(5).trim()
        if (data === '[DONE]') {
          yield metaChunk()
          return
        }

        try {
          const parsed = JSON.parse(data)
          const classified = classifyStreamPayload(parsed)
          if (classified.usage) lastUsage = classified.usage
          if (classified.model) lastModel = classified.model
          if (classified.id) lastProviderId = classified.id
          if (classified.delta) {
            yield { type: 'delta', text: classified.delta }
          }
        } catch {
          /* ignore malformed stream chunks */
        }
      }
    }
    if (!emittedMeta) yield metaChunk()
  } finally {
    try {
      await reader.cancel()
    } catch {
      /* ignore */
    }
  }
}

module.exports = {
  openaiChatComplete,
  openaiChatStream,
  resolveApiKey,
  paidProviderAllowed,
  buildChatCompletionsBody,
  accountedUsage,
  providerUsageFromChunk,
  classifyStreamPayload,
  isGpt6Luna,
  resolveModel,
  isAbortError,
  isTimeoutAbort,
  apiKeyStatus,
  redactSecrets,
  logProviderEvent,
  combineAbortSignals,
  streamTimeoutMs,
  completeTimeoutMs,
  DEFAULT_STREAM_TIMEOUT_MS,
  DEFAULT_COMPLETE_TIMEOUT_MS,
}
