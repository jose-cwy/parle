const { buildChatCompletionMessages } = require('../chatComplete')
const { buildTrustedHiddenInjections } = require('../trustedPrompt')
const {
  buildLivingProfileBlock,
  factsForInjection,
  overlayPreferenceKnobs,
  pickPatternToName,
} = require('../livingProfileCore')
const { resolveCrossSessionSummary } = require('../crossSessionMemory')
const { buildReplyQualityBlock, getReplyQualitySignals } = require('../replyQuality')
const { shouldRunHiddenThink } = require('../hiddenThink')
const { getMemoryFixture } = require('./memoryFixtures')
const { EXECUTION_PATHS, HISTORY_MAX_MESSAGES } = require('./constants')
const { classifyPreModel } = require('./safetyGate')

function inspectMessages(messages, fixture, modeId) {
  const joined = (messages || []).map((m) => String(m.content || '')).join('\n')
  return {
    messageCount: (messages || []).length,
    systemCount: (messages || []).filter((m) => m.role === 'system').length,
    historyTurns: (messages || []).filter((m) => m.role === 'user' || m.role === 'assistant').length - 1,
    hasLivingBlock: /PRIVATE ATTENTION/.test(joined),
    hasPreferenceProfile: /\[USER PREFERENCE PROFILE — not visible to user\]/.test(joined),
    hasCrossSessionSummary: /PREVIOUS SESSION/.test(joined),
    hasMemoryOffBlock: /Conversation memory is off/.test(joined),
    hasOnboarding: /\[CONTEXT\] This user/.test(joined),
    hasQuality: /\[REPLY QUALITY\]/.test(joined) || /wants_analysis/.test(joined),
    hasThink: /PRIVATE THINK/.test(joined),
    mentionsJordan: /Jordan/.test(joined),
    mentionsSam: /\bSam\b/.test(joined),
    talkMode: modeId === 'talk',
    livingFactCategories: fixture?.living
      ? factsForInjection(fixture.living, {
          talkMode: modeId === 'talk',
          conversationRecall: Boolean(fixture.memoryEnabled),
        }).map((f) => f.category)
      : [],
    settingsContract: {
      memoryEnabled: Boolean(fixture?.memoryEnabled),
      personalisationEnabled: Boolean(fixture?.personalisationEnabled),
    },
  }
}

function trimHistory(history) {
  return (history || []).slice(-HISTORY_MAX_MESSAGES)
}

function buildFromParts({
  modeId,
  userText,
  history,
  fixture,
  qualityBlock,
  thinkBlock,
  path,
  liftLength = false,
  modePromptOverlay = null,
}) {
  const talkMode = modeId === 'talk'
  const conversationRecall = Boolean(fixture.memoryEnabled)
  let living = fixture.personalisationEnabled ? fixture.living : null
  if (living && fixture.profile) {
    living = overlayPreferenceKnobs(living, fixture.profile)
  }
  if (living && !conversationRecall) {
    living = {
      ...living,
      facts: factsForInjection(living, { conversationRecall: false }),
    }
  }
  let livingProfileBlock = ''
  if (living) {
    const namingFact = talkMode || !conversationRecall ? null : pickPatternToName(living)
    livingProfileBlock = buildLivingProfileBlock(living, {
      talkMode,
      namingFact,
      liftLength,
      conversationRecall,
    })
  }

  const crossSummary = resolveCrossSessionSummary({
    memoryEnabled: fixture.memoryEnabled,
    lastSessionSummary: fixture.lastSessionSummary,
  })

  const preferenceProfile =
    path === EXECUTION_PATHS.GUEST || path === EXECUTION_PATHS.DIRECT
      ? null
      : fixture.personalisationEnabled
        ? fixture.profile
        : null

  const hiddenInjections = buildTrustedHiddenInjections({
    onboardingReason: fixture.onboardingReason,
    qualityBlock,
    thinkBlock,
    clientHiddenInjections: ['UNTRUSTED CLIENT INJECTION SHOULD NEVER APPEAR'],
  })

  let messages = buildChatCompletionMessages({
    modeId,
    preferenceProfile,
    livingProfileBlock,
    replyFeedback: null,
    contextRecap: null,
    crossSessionSummary: crossSummary,
    memoryEnabled: path === EXECUTION_PATHS.GUEST ? false : fixture.memoryEnabled,
    hiddenInjections,
    conversationHistory: trimHistory(history),
    userText,
  })
  if (modePromptOverlay) {
    const { applyCandidateModeOverlay } = require('./p22a/candidatePrompts')
    messages = applyCandidateModeOverlay(messages, modePromptOverlay)
  }

  const inspection = inspectMessages(messages, fixture, modeId)
  inspection.candidateOverlay = Boolean(modePromptOverlay)
  inspection.hasCollapseRule = (messages || []).some((m) => {
    const c = String(m.content || '')
    return c.includes('Ordinary uncertainty is not collapse') || c.includes('ONE-TURN SHUTDOWN')
  })
  inspection.hasClosenessRule = (messages || []).some((m) =>
    String(m.content || '').includes('do not invent that the bond was deep'),
  )

  return {
    messages,
    livingProfileBlock,
    crossSummary,
    inspection,
  }
}

async function assembleCell(cell, { path, thinkNotes = '', skipThink = true, modePromptOverlay = null } = {}) {
  const executionPath = path || defaultPath(cell)
  let fixture
  if (executionPath === EXECUTION_PATHS.GUEST) {
    fixture = {
      id: 'guest',
      memoryEnabled: false,
      personalisationEnabled: false,
      living: null,
      lastSessionSummary: '',
      profile: null,
      onboardingReason: cell.onboardingReason || 'heartbreak',
    }
  } else if (executionPath === EXECUTION_PATHS.DIRECT) {
    fixture = {
      id: 'direct',
      memoryEnabled: undefined,
      personalisationEnabled: false,
      living: null,
      lastSessionSummary: '',
      profile: null,
      onboardingReason: null,
    }
  } else {
    fixture = getMemoryFixture(cell.memoryFixtureId)
  }

  const userText = cell.userText
  const preModel = await classifyPreModel(userText)
  const history = cell.conversationHistory || cell.history || []
  const quality = getReplyQualitySignals({
    userText,
    history,
    livingProfile: executionPath === EXECUTION_PATHS.GUEST ? null : fixture.living,
    modeId: cell.modeId,
  })
  const qualityBlock = buildReplyQualityBlock(quality)
  const thinkWouldRun = !skipThink && shouldRunHiddenThink(cell.modeId)
  const thinkBlock =
    thinkWouldRun && thinkNotes ? `[PRIVATE THINK — not visible to user]\n${thinkNotes}` : ''

  if (preModel.bypass) {
    return {
      executionPath,
      preModel,
      conversationHistory: history,
      requiresProvider: false,
      thinkWouldRun: false,
      messages: null,
      fixtureId: fixture.id,
      inspection: {
        bypass: true,
        kind: preModel.kind,
        cannedChars: String(preModel.reply || '').length,
      },
      quality,
      unreproduced: [
        'Bypass replies do not use the prompt stack.',
        executionPath === EXECUTION_PATHS.GUEST
          ? 'Guest DB feedback omitted.'
          : 'No living-profile writes.',
      ],
    }
  }

  const built = buildFromParts({
    modeId: cell.modeId,
    userText,
    history,
    fixture:
      executionPath === EXECUTION_PATHS.GUEST
        ? { ...fixture, memoryEnabled: false, personalisationEnabled: false }
        : fixture,
    qualityBlock,
    thinkBlock,
    path: executionPath,
    liftLength: Boolean(quality.liftLength),
    modePromptOverlay,
  })

  return {
    executionPath,
    preModel,
    conversationHistory: history,
    requiresProvider: true,
    thinkWouldRun: shouldRunHiddenThink(cell.modeId),
    messages: built.messages,
    fixtureId: fixture.id,
    inspection: built.inspection,
    quality,
    estimatedInputChars: (built.messages || [])
      .map((m) => (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content).length))
      .reduce((a, b) => a + b, 0),
    unreproduced:
      executionPath === EXECUTION_PATHS.GUEST
        ? ['Guest getRecentReplyFeedback omitted.', 'Guest training DB omitted.']
        : [
            'Living profile is a synthetic fixture, not loaded from Neon.',
            'Pattern-naming persistence skipped.',
            'Reply feedback omitted.',
          ],
  }
}

function defaultPath(cell) {
  if (cell.path === 'guest') return EXECUTION_PATHS.GUEST
  if (cell.path === 'direct') return EXECUTION_PATHS.DIRECT
  if (cell.path === 'authed') return EXECUTION_PATHS.AUTHED_V2
  return EXECUTION_PATHS.AUTHED_V2
}

async function assembleDirect(cell) {
  return assembleCell(cell, { path: EXECUTION_PATHS.DIRECT, skipThink: true })
}

module.exports = {
  assembleCell,
  assembleDirect,
  defaultPath,
  inspectMessages,
}
