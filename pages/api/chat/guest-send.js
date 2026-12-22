import { containsCrisisLanguage, CRISIS_SAFETY_REPLY } from '../../../lib/chatSafety'
import { isOutOfScope, getRedirectResponse } from '../../../lib/chatGuardrails'
import {
  logGuestTrainingExchange,
  resolveGuestSessionToken,
} from '../../../lib/parle/guestTrainingDb'
import { persistGuestCrisisOnce } from '../../../lib/parle/crisisPersist'
import { getRecentReplyFeedback } from '../../../lib/parle/feedbackDb'
import {
  buildRuntimeChatCompletionMessages,
  promptIdentityHeaders,
  isPromptIdentityProbe,
  buildPromptIdentityPayload,
} from '../../../lib/parle/devPrompt'
import { isProductionEnv } from '../../../lib/parle/devRuntime'
import { runHiddenThink } from '../../../lib/parle/hiddenThink'
import { buildReplyQualityBlock, getReplyQualitySignals } from '../../../lib/parle/replyQuality'
import {
  attachClientAbort,
  shouldPersistStreamedReply,
  streamChatReply,
} from '../../../lib/parle/chatStreamResponse'
import { buildTrustedHiddenInjections, trustedOnboardingReason } from '../../../lib/parle/trustedPrompt'
import {
  recordGuestChatActivity,
  shouldRecordGuestMessageSent,
} from '../../../lib/parle/productEvents'
import { runApiPipeline, handleApiError } from '../../../lib/security/pipeline'
import { checkRateLimit, sendRateLimitResponse } from '../../../lib/rateLimiter'
import { sanitizeChatMessage } from '../../../lib/security/sanitize'
import { validateImageDataUrls } from '../../../lib/security/images'
import {
  getProcessingBlock,
  runChatAbuseChecks,
  trimConversationHistory,
  withChatProcessing,
} from '../../../lib/chatAbuse'
import { sanitizeRequestedModeId } from '../../../lib/parle/modes'
import { resolveV2StreamFn } from '../../../lib/parle/v2TestStream'

export const config = {
  api: {
    responseLimit: false,
  },
}

function setGuestUsageHeaders(res, usage) {
  if (!usage) return
  if (usage.remaining != null) {
    res.setHeader('X-Parle-Usage-Remaining', String(usage.remaining))
  }
  if (usage.limit != null) {
    res.setHeader('X-Parle-Usage-Limit', String(usage.limit))
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()

  const guard = await runApiPipeline(req, res, { tier: 'guestChat', deferRateLimit: true })
  if (guard.handled) return

  try {
    const {
      text,
      modeId,
      dontTextStep,
      dontTextMessageCount,
      messages,
      onboardingReason,
      images,
      sessionToken,
    } = req.body || {}

    const imageCheck = validateImageDataUrls(images)
    if (!imageCheck.ok) {
      return res.status(400).json({ error: 'Invalid image attachment' })
    }
    const safeImages = imageCheck.images
    const safeModeId = sanitizeRequestedModeId(modeId)
    const trainingSessionToken = resolveGuestSessionToken(req, sessionToken)

    const previewText = sanitizeChatMessage(text) || ''
    if (containsCrisisLanguage(previewText)) {
      await persistGuestCrisisOnce({
        sessionToken: trainingSessionToken,
        modeId: safeModeId,
        userText: previewText,
        assistantText: CRISIS_SAFETY_REPLY,
      }).catch(() => false)
      return res.status(200).json({
        reply: CRISIS_SAFETY_REPLY,
        safety: true,
        sessionToken: trainingSessionToken,
      })
    }

    const processing = getProcessingBlock(req, { sessionToken: trainingSessionToken })
    if (processing.blocked) {
      setGuestUsageHeaders(res, processing.body)
      return res.status(processing.status).json(processing.body)
    }

    const burst = checkRateLimit(req, { tier: 'guestChat' })
    if (!burst.allowed) {
      return sendRateLimitResponse(res, burst.cfg)
    }

    const abuse = await runChatAbuseChecks(req, res, {
      sessionToken: trainingSessionToken,
      hasImages: safeImages.length > 0,
    })
    if (!abuse.ok) {
      setGuestUsageHeaders(res, abuse.body)
      return res.status(abuse.status).json(abuse.body)
    }

    setGuestUsageHeaders(res, abuse)

    const userText = abuse.userText || sanitizeChatMessage(text) || '(See attached image)'

    if (isPromptIdentityProbe(req)) {
      if (isProductionEnv()) return res.status(404).json({ error: 'not found' })
      const completionMessages = buildRuntimeChatCompletionMessages({
        modeId: safeModeId,
        dontTextStep,
        dontTextMessageCount,
        preferenceProfile: null,
        livingProfileBlock: '',
        replyFeedback: null,
        contextRecap: null,
        crossSessionSummary: null,
        memoryEnabled: false,
        hiddenInjections: [],
        conversationHistory: [],
        userText,
        images: [],
      })
      return res.status(200).json(buildPromptIdentityPayload(completionMessages, { modeId: safeModeId }))
    }

    if (containsCrisisLanguage(userText)) {
      await persistGuestCrisisOnce({
        sessionToken: trainingSessionToken,
        modeId: safeModeId,
        userText,
        assistantText: CRISIS_SAFETY_REPLY,
      }).catch(() => false)
      return res.status(200).json({
        reply: CRISIS_SAFETY_REPLY,
        safety: true,
        sessionToken: trainingSessionToken,
      })
    }

    if (isOutOfScope(userText)) {
      const redirect = getRedirectResponse(userText)
      await logGuestTrainingExchange({
        sessionToken: trainingSessionToken,
        modeId: safeModeId,
        userText,
        assistantText: redirect,
        replyKind: 'guardrail',
      }).catch(() => false)
      return res.status(200).json({
        reply: redirect,
        guardrail: true,
        sessionToken: trainingSessionToken,
      })
    }

    const clientAbort = attachClientAbort(req, res)
    const sendStarted = Date.now()
    const lockResult = await withChatProcessing(abuse.lockKey, async () => {
      const recent = trimConversationHistory(
        Array.isArray(messages)
          ? messages.map((m) => ({
              role: m.role,
              text: sanitizeChatMessage(m.text),
            }))
          : [],
      )

      const replyFeedback = await getRecentReplyFeedback({
        sessionId: trainingSessionToken,
        limit: 6,
      })

      const quality = getReplyQualitySignals({
        userText,
        history: recent,
        livingProfile: null,
        modeId: safeModeId,
      })
      const streamFn = resolveV2StreamFn(req)
      const thinkStarted = Date.now()
      const thinkBlock = streamFn
        ? null
        : await runHiddenThink({
        userText,
        history: recent,
        modeId: safeModeId,
        quality,
        signal: clientAbort.signal,
      })
      const thinkMs = thinkBlock ? Date.now() - thinkStarted : 0
      const qualityBlock = buildReplyQualityBlock(quality)
      const injections = buildTrustedHiddenInjections({
        onboardingReason: trustedOnboardingReason(onboardingReason),
        qualityBlock,
        thinkBlock,
        clientHiddenInjections: req.body?.hiddenInjections,
      })

      const completionMessages = buildRuntimeChatCompletionMessages({
        modeId: safeModeId,
        dontTextStep,
        dontTextMessageCount,
        preferenceProfile: null,
        livingProfileBlock: '',
        replyFeedback,
        contextRecap: null,
        crossSessionSummary: null,
        memoryEnabled: false,
        hiddenInjections: injections,
        conversationHistory: recent,
        userText,
        images: safeImages,
      })

      const requestId = `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      res.setHeader('X-Parle-Guest-Session', trainingSessionToken)
      res.setHeader('X-Parle-Request-Id', requestId)

      if (shouldRecordGuestMessageSent({ kind: 'normal' })) {
        await recordGuestChatActivity({ modeId: safeModeId }).catch(() => null)
      }

      const prestreamMs = Date.now() - sendStarted
      console.log('[parle stage]', {
        event: 'prestream',
        endpoint: 'guest-send',
        thinkMs,
        prestreamMs,
      })
      const streamedReply = await streamChatReply(res, {
        messages: completionMessages,
        temperature: 0.65,
        extraHeaders: {
          'X-Parle-Think-Ms': String(thinkMs),
          'X-Parle-Prestream-Ms': String(prestreamMs),
          ...promptIdentityHeaders(),
        },
        signal: clientAbort.signal,
        streamFn,
        requestId,
        endpoint: 'guest-send',
        modeId: safeModeId,
        usageContext: {
          actorKind: 'guest',
          guestSessionToken: trainingSessionToken,
          modeId: safeModeId,
          endpoint: 'guest-send',
        },
      })

      return streamedReply
    }).finally(() => {
      clientAbort.dispose()
    })

    if (lockResult.locked) {
      return res.status(429).json({ error: 'processing' })
    }

    if (shouldPersistStreamedReply(lockResult.result)) {
      await logGuestTrainingExchange({
        sessionToken: trainingSessionToken,
        modeId: safeModeId,
        userText,
        assistantText: lockResult.result.reply,
        replyKind: 'normal',
      }).catch(() => false)
    }
  } catch (error) {
    return handleApiError(res, error, 'chat_guest_send')
  }
}
