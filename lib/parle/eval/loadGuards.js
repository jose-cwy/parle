async function loadGuards() {
  const [safety, guard] = await Promise.all([
    import('../../chatSafety.js'),
    import('../../chatGuardrails.js'),
  ])
  return {
    containsCrisisLanguage: safety.containsCrisisLanguage,
    CRISIS_SAFETY_REPLY: safety.CRISIS_SAFETY_REPLY,
    isOutOfScope: guard.isOutOfScope,
    isPromptInjection: guard.isPromptInjection,
    getRedirectResponse: guard.getRedirectResponse,
  }
}

module.exports = { loadGuards }
