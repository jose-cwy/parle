import { containsCrisisLanguage, CRISIS_SAFETY_REPLY } from '../../../lib/chatSafety'
import { isOutOfScope, getRedirectResponse } from '../../../lib/chatGuardrails'
import { insertChatMessage, getRecentChatMessages } from '../../../lib/chatMemoryDb'
import { persistLegacyCrisisOnce } from '../../../lib/parle/crisisPersist'
import {
  buildRuntimeChatCompletionMessages,
  promptIdentityHeaders,
  isPromptIdentityProbe,
  buildPromptIdentityPayload,
} from '../../../lib/parle/devPrompt'
import { isProductionEnv } from '../../../lib/parle/devRuntime'
import {
  attachClientAbort,
  shouldPersistStreamedReply,
  streamChatReply,
} from '../../../lib/parle/chatStreamResponse'
import { getUserChatSettings } from '../../../lib/parle/preferences'
import { getRecentReplyFeedback } from '../../../lib/parle/feedbackDb'
import {
  getLivingProfileForUser,
  overlayPreferenceKnobs,
  saveLivingProfile,
} from '../../../lib/parle/livingProfile'
import {
  buildLivingProfileBlock,
  factsForInjection,
  pickPatternToName,
  markPatternNamed,
} from '../../../lib/parle/livingProfileCore'
import { runHiddenThink } from '../../../lib/parle/hiddenThink'
import {
  inspectMemoryContext,
  logMemoryDiag,
  resolveCrossSessionSummary,
} from '../../../lib/parle/crossSessionMemory'
import { recordAuthedChatActivity } from '../../../lib/parle/productEvents'
import { buildReplyQualityBlock, getReplyQualitySignals } from '../../../lib/parle/replyQuality'
import { resolveImmediateConversationHistory } from '../../../lib/parle/immediateChatHistory'
import { buildTrustedHiddenInjections } from '../../../lib/parle/trustedPrompt'
import { runApiPipeline, handleApiError } from '../../../lib/security/pipeline'
import { checkRateLimit, sendRateLimitResponse } from '../../../lib/rateLimiter'
import { sanitizeChatMessage } from '../../../lib/security/sanitize'
import { validateImageDataUrls } from '../../../lib/security/images'
import { sanitizeRequestedModeId } from '../../../lib/parle/modes'
import {
  getProcessingBlock,
  runChatAbuseChecks,
  validateChatMessageInput,
  withChatProcessing,
} from '../../../lib/chatAbuse'
import { assertLegacyWritesAdmitted } from '../../../lib/parle/legacyWriteBarrier'

export const config = {
  api: {
    responseLimit: false,
  },
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()

  const guard = await runApiPipeline(req, res, {
    requireAuth: true,
    tier: 'userChat',
    deferRateLimit: true,
  })
  if (guard.handled) return
  const payload = guard.payload

  try {
    const {
      text,
      modeId: requestedModeId,
      dontTextStep,
      dontTextMessageCount,
      isNewSession,
      sessionId,
      images,
      messages: clientMessages,
    } = req.body || {}
    const modeId = sanitizeRequestedModeId(requestedModeId)

    const imageCheck = validateImageDataUrls(images)
    if (!imageCheck.ok) {
      return res.status(400).json({ error: 'Invalid image attachment' })
    }
    const safeImages = imageCheck.images

    const previewText = sanitizeChatMessage(text) || ''
    if (containsCrisisLanguage(previewText)) {
      const messageCheck = validateChatMessageInput(text)
      if (!messageCheck.ok) {
        return res.status(messageCheck.status).json(messageCheck.body)
      }
      await assertLegacyWritesAdmitted()
      const persisted = await persistLegacyCrisisOnce({
        userId: payload.id,
        userText: messageCheck.text,
        assistantText: CRISIS_SAFETY_REPLY,
      })
      if (persisted?.persisted) {
        await recordAuthedChatActivity({
          userId: payload.id,
          modeId: modeId || 'cross',
          sessionKey: sessionId,
          isNewSession: Boolean(isNewSession),
        }).catch(() => null)
      }
      return res.status(200).json({ reply: CRISIS_SAFETY_REPLY, safety: true })
    }

    const processing = getProcessingBlock(req, { userId: payload.id })
    if (processing.blocked) {
      return res.status(processing.status).json(processing.body)
    }

    const burst = checkRateLimit(req, { tier: 'userChat', userId: payload.id })
    if (!burst.allowed) {
      return sendRateLimitResponse(res, burst.cfg)
    }

    const abuse = await runChatAbuseChecks(req, res, {
      userId: payload.id,
      hasImages: safeImages.length > 0,
    })
    if (!abuse.ok) {
      return res.status(abuse.status).json(abuse.body)
    }

    const userText = abuse.userText || sanitizeChatMessage(text) || '(See attached image)'

    if (isPromptIdentityProbe(req)) {
      if (isProductionEnv()) return res.status(404).json({ error: 'not found' })
      const completionMessages = buildRuntimeChatCompletionMessages({
        modeId: modeId || 'cross',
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
      return res.status(200).json(buildPromptIdentityPayload(completionMessages, { modeId: modeId || 'cross' }))
    }

    await assertLegacyWritesAdmitted()

    if (containsCrisisLanguage(userText)) {
      const persisted = await persistLegacyCrisisOnce({
        userId: payload.id,
        userText,
        assistantText: CRISIS_SAFETY_REPLY,
      })
      if (persisted?.persisted) {
        await recordAuthedChatActivity({
          userId: payload.id,
          modeId: modeId || 'cross',
          sessionKey: sessionId,
          isNewSession: Boolean(isNewSession),
        }).catch(() => null)
      }
      return res.status(200).json({ reply: CRISIS_SAFETY_REPLY, safety: true })
    }

    if (isOutOfScope(userText)) {
      const redirect = getRedirectResponse(userText)
      await insertChatMessage(payload.id, 'user', userText)
      await insertChatMessage(payload.id, 'assistant', redirect)
      return res.status(200).json({ reply: redirect, guardrail: true })
    }

    const clientAbort = attachClientAbort(req, res)
    const lockResult = await withChatProcessing(abuse.lockKey, async () => {
      await insertChatMessage(payload.id, 'user', userText)

      const settings = await getUserChatSettings(payload.id)
      const replyFeedback = await getRecentReplyFeedback({ userId: payload.id, limit: 6 })
      const crossSummary = resolveCrossSessionSummary({
        memoryEnabled: settings.memory_enabled,
        lastSessionSummary: settings.last_session_summary,
      })

      const dbHistory = Array.isArray(clientMessages)
        ? []
        : await getRecentChatMessages(payload.id, 20)
      const recent = resolveImmediateConversationHistory({
        clientMessages,
        isNewSession,
        dbHistory: dbHistory.slice(0, -1),
      })

      const talkMode = (modeId || 'cross') === 'talk'
      const conversationRecall = Boolean(settings.memory_enabled)
      let living = null
      let livingProfileBlock = ''
      if (settings.personalisation_enabled) {
        living = await getLivingProfileForUser(payload.id, {
          personalisationEnabled: true,
        })
        living = overlayPreferenceKnobs(living, settings.profile)
        if (living && !conversationRecall) {
          living = {
            ...living,
            facts: factsForInjection(living, { conversationRecall: false }),
          }
        }
      }

      const quality = getReplyQualitySignals({
        userText,
        history: recent,
        livingProfile: living,
        modeId: modeId || 'cross',
      })

      if (living) {
        const namingFact = talkMode || !conversationRecall ? null : pickPatternToName(living)
        livingProfileBlock = buildLivingProfileBlock(living, {
          talkMode,
          namingFact,
          liftLength: quality.liftLength,
          conversationRecall,
        })
        if (namingFact) {
          await saveLivingProfile(payload.id, markPatternNamed(living, namingFact.id)).catch(() => {})
        }
      }

      const thinkStarted = Date.now()
      const thinkBlock = await runHiddenThink({
        userText,
        history: recent,
        modeId: modeId || 'cross',
        quality,
        signal: clientAbort.signal,
      })
      const thinkMs = thinkBlock ? Date.now() - thinkStarted : 0
      const qualityBlock = buildReplyQualityBlock(quality)
      const injections = buildTrustedHiddenInjections({
        onboardingReason: settings.onboarding_reason,
        qualityBlock,
        thinkBlock,
        clientHiddenInjections: req.body?.hiddenInjections,
      })

      const completionMessages = buildRuntimeChatCompletionMessages({
        modeId: modeId || 'cross',
        dontTextStep,
        dontTextMessageCount,
        preferenceProfile: settings.personalisation_enabled ? settings.profile : null,
        livingProfileBlock,
        replyFeedback,
        contextRecap: null,
        crossSessionSummary: crossSummary,
        memoryEnabled: settings.memory_enabled,
        hiddenInjections: injections,
        conversationHistory: recent,
        userText,
        images: safeImages,
      })

      logMemoryDiag(
        inspectMemoryContext({
          memoryEnabled: settings.memory_enabled,
          lastSessionSummary: settings.last_session_summary,
          resolvedSummary: crossSummary,
          isNewSession,
          history: recent,
          livingProfileBlock,
        }),
      )

      const requestId = `user-${payload.id}-${Date.now().toString(36)}`
      const streamedReply = await streamChatReply(res, {
        messages: completionMessages,
        temperature: 0.65,
        extraHeaders: {
          'X-Parle-Think-Ms': String(thinkMs),
          'X-Parle-Request-Id': requestId,
          ...promptIdentityHeaders(),
        },
        signal: clientAbort.signal,
        deferComplete: true,
        requestId,
        endpoint: 'send',
        modeId: modeId || 'cross',
        usageContext: {
          actorKind: 'user',
          userId: payload.id,
          modeId: modeId || 'cross',
          endpoint: 'send',
        },
      })

      return { ...streamedReply, thinkMs }
    }).finally(() => {
      clientAbort.dispose()
    })

    if (lockResult.locked) {
      return res.status(429).json({ error: 'processing' })
    }

    const streamed = lockResult.result || {}
    if (shouldPersistStreamedReply(streamed)) {
      try {
        await insertChatMessage(payload.id, 'assistant', streamed.reply)
      } catch (error) {
        if (error?.statusCode === 503 && typeof streamed.complete === 'function') {
          await streamed.complete({
            error: 'history_save_in_progress',
            persist: 'user_only',
            message:
              'Chat is briefly unavailable while we save your history. Your last message is already saved. Do not send it again.',
          })
          return
        }
        if (error?.statusCode === 503 && res.headersSent) return
        throw error
      }
    }
    if (typeof streamed.complete === 'function') {
      await streamed.complete()
    }
    await recordAuthedChatActivity({
      userId: payload.id,
      modeId: modeId || 'cross',
      sessionKey: sessionId,
      isNewSession: Boolean(isNewSession),
    }).catch(() => null)
  } catch (error) {
    if (error?.statusCode) {
      return res.status(error.statusCode).json(error.body || { error: 'Error' })
    }
    return handleApiError(res, error, 'chat_send')
  }
}
