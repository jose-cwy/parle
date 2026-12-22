const { runApiPipeline, handleApiError } = require('../../../../lib/security/pipeline')
const { sendConversationMessage, getConversation } = require('../../../../lib/parle/conversations')
const {
  authorizeConversationSend,
  sendAuthorizedError,
} = require('../../../../lib/parle/conversationSendPolicy')
const { buildV2CompletionMessages } = require('../../../../lib/parle/conversationComplete')
const { resolveV2StreamFn } = require('../../../../lib/parle/v2TestStream')
const { recordAuthedChatActivity } = require('../../../../lib/parle/productEvents')
const { validateImageDataUrls } = require('../../../../lib/security/images')
const { attachClientAbort } = require('../../../../lib/parle/chatStreamResponse')
const { assertV2WritesAllowed } = require('../../../../lib/parle/v2Rollout')
const { sanitizeRequestedModeId } = require('../../../../lib/parle/modes')
const {
  buildRuntimeChatCompletionMessages,
  isPromptIdentityProbe,
  buildPromptIdentityPayload,
} = require('../../../../lib/parle/devPrompt')
const { isProductionEnv } = require('../../../../lib/parle/devRuntime')

function sendRouteError(res, error, context) {
  if (error?.statusCode) {
    return res.status(error.statusCode).json(error.body || { error: 'Error' })
  }
  return handleApiError(res, error, context)
}

async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()

  const guard = await runApiPipeline(req, res, {
    requireAuth: true,
    tier: 'userChat',
    deferRateLimit: true,
  })
  if (guard.handled) return

  try {
    await assertV2WritesAllowed()
  } catch (error) {
    return sendRouteError(res, error, 'conversations_send')
  }

  const body = req.body || {}
  const conversationId = req.query.id
  const userId = guard.payload.id
  const modeId = sanitizeRequestedModeId(body.modeId)

  if (isPromptIdentityProbe(req)) {
    if (isProductionEnv()) return res.status(404).json({ error: 'not found' })
    const completionMessages = buildRuntimeChatCompletionMessages({
      modeId: modeId || 'cross',
      dontTextStep: body.dontTextStep,
      dontTextMessageCount: body.dontTextMessageCount,
      preferenceProfile: null,
      livingProfileBlock: '',
      replyFeedback: null,
      contextRecap: null,
      crossSessionSummary: null,
      memoryEnabled: false,
      hiddenInjections: [],
      conversationHistory: [],
      userText: String(body.text || '').trim() || 'identity probe',
      images: [],
    })
    return res.status(200).json(buildPromptIdentityPayload(completionMessages, { modeId: modeId || 'cross' }))
  }

  try {
    const imageCheck = validateImageDataUrls(body.images)
    if (!imageCheck.ok) {
      return res.status(400).json({ error: 'Invalid image attachment' })
    }

    const decision = await authorizeConversationSend(req, {
      userId,
      conversationId,
      text: body.text,
      idempotencyKey: body.idempotencyKey,
    })
    if (decision.handled) {
      return sendAuthorizedError(res, decision)
    }
    if (decision.replay) {
      const replayed = await sendConversationMessage(req, res, {
        userId,
        conversationId,
        text: decision.userText,
        idempotencyKey: body.idempotencyKey,
      })
      return res.status(200).json({
        replay: true,
        requestId: replayed.requestId,
        conversationId: replayed.conversationId,
        reply: replayed.reply || '',
      })
    }

    const { containsCrisisLanguage, CRISIS_SAFETY_REPLY } = await import('../../../../lib/chatSafety.js')
    const { isOutOfScope, getRedirectResponse } = await import('../../../../lib/chatGuardrails.js')

    if (containsCrisisLanguage(decision.userText)) {
      const result = await sendConversationMessage(req, res, {
        userId,
        conversationId,
        text: decision.userText,
        idempotencyKey: body.idempotencyKey,
        clientMessageId: body.clientMessageId,
        safetyReply: CRISIS_SAFETY_REPLY,
        safetyKind: 'safety',
      })
      if (result.replay) {
        return res.status(200).json({
          replay: true,
          requestId: result.requestId,
          conversationId: result.conversationId,
          reply: result.reply || CRISIS_SAFETY_REPLY,
          safety: true,
        })
      }
      if (!result.duplicate) {
        await recordAuthedChatActivity({
          userId,
          modeId,
          sessionKey: conversationId,
          isNewSession: false,
        }).catch(() => null)
      }
      return res.status(200).json({
        reply: result.reply || CRISIS_SAFETY_REPLY,
        safety: true,
        requestId: result.requestId,
        conversationId,
      })
    }

    if (isOutOfScope(decision.userText)) {
      const redirect = getRedirectResponse(decision.userText)
      const result = await sendConversationMessage(req, res, {
        userId,
        conversationId,
        text: decision.userText,
        idempotencyKey: body.idempotencyKey,
        clientMessageId: body.clientMessageId,
        safetyReply: redirect,
        safetyKind: 'guardrail',
      })
      return res.status(200).json({
        reply: result.reply || redirect,
        guardrail: true,
        requestId: result.requestId,
        conversationId,
      })
    }

    const streamFn = resolveV2StreamFn(req)
    const sendStarted = Date.now()
    const result = await sendConversationMessage(req, res, {
      userId,
      conversationId,
      text: decision.userText,
      idempotencyKey: body.idempotencyKey,
      clientMessageId: body.clientMessageId,
      clientMessages: body.messages,
      streamFn,
      async prepareCompletion() {
        const historyAbort = attachClientAbort(req, res)
        try {
          const thread = await getConversation(userId, conversationId, { limit: 20 })
          const completion = await buildV2CompletionMessages({
            userId,
            userText: decision.userText,
            modeId,
            dontTextStep: body.dontTextStep,
            dontTextMessageCount: body.dontTextMessageCount,
            conversationHistory: (thread.messages || []).slice(0, -1),
            images: imageCheck.images,
            clientHiddenInjections: body.hiddenInjections,
            signal: historyAbort.signal,
            skipThink: Boolean(streamFn) || process.env.PARLE_V2_TEST_STUB === '1',
          })
          const thinkMs = Number(completion.thinkMs) || 0
          const prestreamMs = Date.now() - sendStarted
          res.setHeader('X-Parle-Think-Ms', String(thinkMs))
          res.setHeader('X-Parle-Prestream-Ms', String(prestreamMs))
          console.log('[parle stage]', {
            event: 'prestream',
            endpoint: 'conversations',
            thinkMs,
            prestreamMs,
          })
          return completion.messages
        } finally {
          historyAbort.dispose()
        }
      },
    })
    if (result?.replay) {
      return res.status(200).json({
        replay: true,
        requestId: result.requestId,
        conversationId: result.conversationId,
        reply: result.reply || '',
      })
    }
    await recordAuthedChatActivity({
      userId,
      modeId,
      sessionKey: conversationId,
      isNewSession: false,
    }).catch(() => null)
    return
  } catch (error) {
    if (res.headersSent) {
      try {
        res.end()
      } catch {
        /* ignore */
      }
      return
    }
    return sendRouteError(res, error, 'conversations_send')
  }
}

module.exports = handler
module.exports.default = handler
module.exports.config = {
  api: {
    responseLimit: false,
  },
}
