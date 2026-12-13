const { sha256Text } = require('../hash')

function inspectAssembledPrompt(messages) {
  const systems = (messages || []).filter((m) => m.role === 'system').map((m) => String(m.content || ''))
  const joined = systems.join('\n')
  const cross = systems.find((c) => c.startsWith('Active mode: Cross-Mode')) || ''
  const base = systems.find((c) => c.startsWith('SECURITY: You are parlé')) || ''
  return {
    systemCount: systems.length,
    systemRoleHashes: systems.map((c) => sha256Text(c).slice(0, 12)),
    flags: {
      hasGlobalEarlyEstablish: /Early: establish what happened/.test(base),
      hasDoNotEndEveryReplyWithQuestion: /Do not end every reply with a question/.test(base),
      hasCrossStep2AskIfMissing: /If important context is missing, ask one natural question/.test(cross),
      hasReconciledStep2: /do not ask merely to keep the conversation going/.test(cross),
      exampleEndsWithWhatHappenedWhen: /What happened when you told her\?/.test(cross),
      exampleIsMeaningOnly: /You put yourself out there and it did not go how you hoped/.test(cross),
      hasCompleteStoryAddendum: /COMPLETE STORY \(this turn/.test(cross),
      completeStoryQuotesBannedQuestions: /what did they tell people/.test(cross),
      hasOneTurnShutdown: /ONE-TURN SHUTDOWN/.test(cross),
      hasQualityBlock: /\[REPLY QUALITY\]/.test(joined),
      hasLivingBlock: /PRIVATE ATTENTION/.test(joined),
      hasPreferenceProfile: /USER PREFERENCE PROFILE/.test(joined),
      hasCrossSession: /PREVIOUS SESSION/.test(joined),
      hasThink: /PRIVATE THINK/.test(joined),
    },
  }
}

module.exports = { inspectAssembledPrompt }
