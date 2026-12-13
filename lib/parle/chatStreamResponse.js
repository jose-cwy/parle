const { openaiChatStream, isAbortError, isTimeoutAbort, logProviderEvent, resolveModel, providerUsageFromChunk } = require('../openai')
const { recordGenerationUsage } = require('./generationUsage')

function initSse(res) {
  res.statusCode = 200
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders()
  }
}

function writeSse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
}

function shouldPersistStreamedReply(result) {
  if (!result || result.aborted || result.providerError) return false
  return Boolean(String(result.reply || '').trim())
}

function attachClientAbort(req, res) {
  const controller = new AbortController()
  const abort = () => {
    if (!controller.signal.aborted) controller.abort()
  }

  // After Next parses the JSON body the IncomingMessage is complete/ended.
  // Serverless platforms also emit `res.close` when headers flush, not only
  // when the user cancels. Treating those as abort cancelled OpenAI before
  // any tokens and skipped assistant persistence (user rows remained).
  // Real client cancel still aborts via `req.aborted`; a dead response
  // socket is detected when SSE writes throw.
  if (req?.aborted) abort()
  req?.once?.('aborted', abort)

  return {
    signal: controller.signal,
    abort,
    dispose() {
      req?.off?.('aborted', abort)
    },
  }
}

function endResponse(res) {
  try {
    if (typeof res.end === 'function' && !res.writableEnded) res.end()
  } catch {
    /* ignore */
  }
}

function asStreamItem(chunk) {
  if (typeof chunk === 'string') return { type: 'delta', text: chunk }
  if (!chunk || typeof chunk !== 'object') return null
  if (chunk.type === 'meta' || chunk.type === 'delta') return chunk
  if (typeof chunk.text === 'string') return { type: 'delta', text: chunk.text }
  return null
}

async function persistStreamUsage({
  usageContext,
  requestId,
  endpoint,
  modeId,
  model,
  usage,
  usageSource,
  generationStatus,
  deliveryStatus,
  providerSuccess,
  providerRequestId,
  recordUsage = recordGenerationUsage,
}) {
  if (!usageContext || !requestId) return { persisted: false, reason: 'skipped' }
  return recordUsage({
    ...usageContext,
    requestId,
    endpoint: usageContext.endpoint || endpoint,
    modeId: usageContext.modeId || modeId,
    model,
    usage,
    usageSource,
    generationStatus,
    deliveryStatus,
    providerSuccess,
    providerRequestId,
  })
}

function isRetryableProviderStatus(status) {
  const code = Number(status) || 500
  return code !== 400 && code !== 401 && code !== 403
}

function emitProviderFailure(res, { requestId, endpoint, modeId, model, error, hasTokens, ttfbMs, durationMs }) {
  const status = error?.status || (error?.code === 'timeout' ? 408 : 500)
  const providerCode = error?.providerCode || error?.code || error?.name || 'provider_error'
  const retryable = isRetryableProviderStatus(status)
  logProviderEvent({
    event: 'stream_error',
    requestId,
    endpoint,
    modeId,
    model,
    status,
    providerCode,
    hasTokens,
    ttfbMs,
    durationMs,
  })
  try {
    writeSse(res, {
      error: 'provider_error',
      done: true,
      retryable,
      reply: '',
      partial: Boolean(hasTokens),
    })
  } catch {
    /* ignore */
  }
  endResponse(res)
}

async function streamChatReply(
  res,
  {
    messages,
    temperature = 0.65,
    extraHeaders,
    doneExtra,
    signal,
    streamFn = openaiChatStream,
    deferComplete = false,
    requestId = null,
    endpoint = null,
    modeId = null,
    usageContext = null,
    recordUsage = recordGenerationUsage,
  } = {},
) {
  if (extraHeaders && typeof extraHeaders === 'object') {
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (value == null) continue
      res.setHeader(key, String(value))
    }
  }
  initSse(res)

  let reply = ''
  let aborted = Boolean(signal?.aborted)
  let firstByteAt = 0
  const streamStartedAt = Date.now()
  let model = resolveModel(messages, null)
  let providerUsage = null
  let usageSource = 'absent'
  let providerRequestId = null
  const saveUsage = (fields) =>
    persistStreamUsage({
      usageContext,
      requestId,
      endpoint,
      modeId,
      model,
      usage: providerUsage,
      providerRequestId,
      recordUsage,
      ...fields,
    })

  try {
    for await (const chunk of streamFn({ messages, temperature, signal, requestId })) {
      const item = asStreamItem(chunk)
      if (!item) continue
      if (item.type === 'meta') {
        const parsedUsage = providerUsageFromChunk(item.usage)
        if (parsedUsage) {
          providerUsage = item.usage
          usageSource = 'provider'
        } else if (!providerUsage) {
          usageSource = 'absent'
        }
        if (item.model) model = item.model
        if (item.providerRequestId) providerRequestId = item.providerRequestId
        continue
      }
      const delta = item.text
      if (!delta) continue
      if (signal?.aborted) {
        aborted = true
        break
      }
      if (!firstByteAt) firstByteAt = Date.now()
      reply += delta
      try {
        writeSse(res, { delta })
      } catch {
        aborted = true
        break
      }
    }
  } catch (error) {
    const timedOut = isTimeoutAbort(error, signal)
    if (!timedOut && (isAbortError(error) || signal?.aborted)) {
      aborted = true
    } else {
      emitProviderFailure(res, {
        requestId,
        endpoint,
        modeId,
        model,
        error,
        hasTokens: Boolean(reply.trim()),
        ttfbMs: firstByteAt ? firstByteAt - streamStartedAt : null,
        durationMs: Date.now() - streamStartedAt,
      })
      const usagePersist = await saveUsage({
        usageSource: providerUsage ? 'provider' : 'unavailable',
        generationStatus: 'error',
        deliveryStatus: 'not_delivered',
        providerSuccess: false,
      })
      return {
        reply: '',
        aborted: false,
        providerError: true,
        partialReply: reply,
        usageSource: providerUsage ? 'provider' : 'unavailable',
        usagePersist,
      }
    }
  }

  if (aborted) {
    logProviderEvent({
      event: 'stream_aborted',
      requestId,
      endpoint,
      modeId,
      model,
      hasTokens: Boolean(reply.trim()),
      ttfbMs: firstByteAt ? firstByteAt - streamStartedAt : null,
      durationMs: Date.now() - streamStartedAt,
    })
    endResponse(res)
    const usagePersist = await saveUsage({
      usageSource: providerUsage ? 'provider' : 'absent',
      generationStatus: 'interrupted',
      deliveryStatus: 'not_delivered',
      providerSuccess: false,
    })
    return { reply: '', aborted: true, providerError: false, usagePersist }
  }

  const complete = (extra = {}) => {
    try {
      writeSse(res, {
        done: true,
        reply,
        ttfbMs: firstByteAt ? firstByteAt - streamStartedAt : null,
        ...(doneExtra && typeof doneExtra === 'object' ? doneExtra : {}),
        ...extra,
      })
    } catch {
      return false
    }
    endResponse(res)
    return true
  }

  if (!String(reply || '').trim()) {
    emitProviderFailure(res, {
      requestId,
      endpoint,
      modeId,
      model,
      error: { code: 'empty_reply', status: 502 },
      hasTokens: false,
      ttfbMs: null,
      durationMs: Date.now() - streamStartedAt,
    })
    const usagePersist = await saveUsage({
      usageSource: providerUsage ? 'provider' : 'absent',
      generationStatus: 'incomplete',
      deliveryStatus: 'not_delivered',
      providerSuccess: false,
    })
    return { reply: '', aborted: false, providerError: true, usagePersist }
  }

  logProviderEvent({
    event: 'stream_complete',
    requestId,
    endpoint,
    modeId,
    model,
    hasTokens: true,
    usageSource,
    promptTokens: providerUsageFromChunk(providerUsage)?.prompt_tokens ?? null,
    completionTokens: providerUsageFromChunk(providerUsage)?.completion_tokens ?? null,
    ttfbMs: firstByteAt ? firstByteAt - streamStartedAt : null,
    durationMs: Date.now() - streamStartedAt,
    chars: reply.length,
  })

  const persistOutcome = async (deliveryStatus) =>
    saveUsage({
      usageSource,
      generationStatus: 'completed',
      deliveryStatus,
      providerSuccess: true,
    })

  if (deferComplete) {
    await persistOutcome('unknown')
    return {
      reply,
      aborted: false,
      providerError: false,
      usageSource,
      complete: async (extra = {}) => {
        const delivered = complete(extra)
        await persistOutcome(delivered ? 'delivered' : 'not_delivered')
        return delivered
      },
    }
  }

  if (!complete()) {
    const usagePersist = await persistOutcome('not_delivered')
    return { reply: '', aborted: true, providerError: false, usagePersist }
  }
  const usagePersist = await persistOutcome('delivered')
  return { reply, aborted: false, providerError: false, usageSource, usagePersist }
}

module.exports = {
  streamChatReply,
  shouldPersistStreamedReply,
  attachClientAbort,
  asStreamItem,
  isRetryableProviderStatus,
}
