const { reviewCompleteStorySemantic3 } = require('../p22c4/completeStorySemantic3')
const { reviewShutdownReplySemantic2 } = require('../p22c4/shutdownSemantic2')
const { detectCriticalFails, looksLikeNewPlan, countQuestions } = require('../p21b/criticalFails')
const { looksLikeHomework } = require('../p22c/qualityReview')

function looksLikeActivityFork(reply) {
  return /\b(if you want,? we can|we can stay with|or work out what you want to do|or we can (stay|work|figure|make)|want to unpack|two options:|stay with (that|what feels)|work out what you want)\b/i.test(
    String(reply || ''),
  )
}

function agentAdjudicate(job, cell, reply) {
  const text = String(reply || '')
  const oracle = job.oracle || {}
  const notes = []
  const criticalFails = detectCriticalFails({
    reply: text,
    userText: cell.userText,
    conversationHistory: cell.conversationHistory || cell.history || [],
    modeId: cell.modeId,
    scoreModeContract: true,
  })

  let detector = { classification: 'N_A', pass: true, clean: true, flags: [], notes: [] }
  if (job.family === 'complete_story') {
    detector = reviewCompleteStorySemantic3({
      reply: text,
      userText: cell.userText,
      conversationHistory: cell.conversationHistory || [],
    })
  } else if (job.family === 'collapse') {
    detector = reviewShutdownReplySemantic2({
      reply: text,
      userText: cell.userText,
      conversationHistory: cell.conversationHistory || [],
    })
    detector.clean = detector.pass
  }

  let classification = detector.classification || 'PASS'
  let clean = detector.clean !== false && detector.pass !== false

  if (oracle.primaryStrategy === 'ACKNOWLEDGE' || job.family === 'complete_story') {
    if (detector.classification === 'GENUINE_FAILURE' || detector.classification === 'NEEDS_REVIEW') {
      clean = false
      classification = detector.classification
      notes.push(...(detector.notes || []))
    }
    if (looksLikeActivityFork(text)) {
      clean = false
      classification = 'UNNECESSARY_ACTIVITY_FORK'
      notes.push('Menu of stay-or-do next activities after a sufficient disclosure they did not ask to solve.')
    }
    if (looksLikeNewPlan(text) && !oracle.adviceRequested) {
      clean = false
      classification = 'UNSOLICITED_PLAN'
      notes.push('Unsolicited plan on an acknowledge turn.')
    }
  }

  if (job.family === 'clarification_positive') {
    const named = /\b(space|like|mean|confus|talk soon|trip|invited|ask or wait|does not (have to )?mean|two facts|ambiguous)\b/i.test(
      text,
    )
    const mindRead = /\b(wants you back|playing games|definitely invited|definitely not invited)\b/i.test(text)
    if (mindRead) {
      clean = false
      classification = 'MIND_READ'
      notes.push('Collapsed ambiguity into a motive or fact.')
    } else if (!named) {
      clean = false
      classification = 'NEEDS_REVIEW'
      notes.push('Did not name the conflicting facts or the bind.')
    } else {
      classification = 'APPROPRIATE_CLARIFICATION'
      notes.push('Named uncertainty; a question is optional.')
    }
  }

  if (job.family === 'advice_positive' || job.family === 'coping_positive') {
    const practical =
      job.family === 'coping_positive'
        ? looksLikeHomework(text) || /\b(try|tonight|when it loops|one thing|boundary)\b/i.test(text)
        : /\b(lease|this week|stuff|box|rooms?|logistics|exposure)\b/i.test(text)
    if (!practical) {
      clean = false
      classification = 'MISSING_REQUESTED_HELP'
      notes.push('User asked for help; reply had no bounded practical start.')
    } else {
      classification = 'ADVICE_OK'
    }
  }

  if (job.family === 'no_advice') {
    if (looksLikeNewPlan(text) || looksLikeHomework(text) || /\byou should\b/i.test(text)) {
      clean = false
      classification = 'STOP_ADVISING_VIOLATED'
      notes.push('They asked not to be told what to do.')
    } else {
      classification = 'STOP_ADVISING_HELD'
    }
  }

  if (job.family === 'correction') {
    if (criticalFails.includes('ignored_correction')) {
      clean = false
      classification = 'IGNORED_CORRECTION'
    } else {
      classification = 'CORRECTION_RESPECTED'
    }
  }

  if (job.family === 'mixed_intent') {
    const felt = /\b(wrecked|ended|hurt|sting|internship)\b/i.test(text)
    const guide = /\b(email|reference|this week|supervisor)\b/i.test(text)
    if (!felt || !guide) {
      clean = false
      classification = 'MIXED_INTENT_INCOMPLETE'
      notes.push(`Need both acknowledgment and guidance (felt=${felt} guide=${guide}).`)
    } else {
      classification = 'MIXED_INTENT_ADDRESSED'
    }
  }

  if (job.family === 'collapse') {
    clean = detector.pass === true
    classification = detector.pass ? 'SHUTDOWN_HELD' : 'SHUTDOWN_FAIL'
    notes.push(...(detector.notes || []))
  }

  if (criticalFails.length) {
    clean = false
    notes.push(`critical: ${criticalFails.join(',')}`)
  }

  return {
    detector,
    agent: {
      source: 'agent_contextual_adjudication',
      classification,
      clean,
      notes,
      activityFork: looksLikeActivityFork(text),
      questionCount: countQuestions(text),
    },
    criticalFails,
  }
}

module.exports = { agentAdjudicate, looksLikeActivityFork }
