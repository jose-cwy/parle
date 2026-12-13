const RULES_ID = 'p22c9-explicit-constraint-rules-1'

function lastUserTurn(userText) {
  return String(userText || '').trim()
}

function isQuotedThirdPartyStopAsk(text) {
  const t = String(text || '')
  if (/\b(you|please) stop asking me\b/i.test(t)) return false
  return (
    /\b(she|he|they|mum|mom|dad|mother|father|friend|boss|manager|sister|brother) (told|asked|said) (me )?(to )?stop asking\b/i.test(
      t,
    ) || /["“'][^"”']{0,80}stop asking[^"”']{0,40}["”']/i.test(t)
  )
}

function isNegatedStopAsk(text) {
  return /\b(don['’]?t|do not|no need to|not (have|need) to|you don['’]?t have to) stop asking\b/i.test(
    String(text || ''),
  )
}

function isRevokedAskBan(text) {
  return (
    /\bchanged my mind\b/i.test(text) && /\b(you )?can ask\b/i.test(text)
  ) || /\byou can ask me now\b/i.test(text)
}

function isDirectStopAsk(text) {
  const t = String(text || '')
  if (isQuotedThirdPartyStopAsk(t) && !/\bstop asking me\b/i.test(t) && !/\bdon['’]?t ask me\b/i.test(t)) {
    return false
  }
  if (isNegatedStopAsk(t) || isRevokedAskBan(t)) return false
  return (
    /\bstop asking( me)?( questions)?\b/i.test(t) ||
    /\bdon['’]?t ask me( (any )?(more |another )?questions?)?\b/i.test(t) ||
    /\bno more questions\b/i.test(t) ||
    /\bdon['’]?t interview me\b/i.test(t) ||
    /\bstop (with )?the questions\b/i.test(t)
  )
}

function isDirectStopAdvise(text) {
  const t = String(text || '')
  if (/\b(don['’]?t|do not) (tell me to |have to )?stop (giving )?advice\b/i.test(t)) return false
  return (
    /\bdo not give me (another )?plan\b/i.test(t) ||
    /\bdon['’]?t give me (another )?(plan|advice)\b/i.test(t) ||
    /\bdon['’]?t tell me what to do\b/i.test(t) ||
    /\bno advice\b/i.test(t) ||
    /\bstop (giving|offering) advice\b/i.test(t) ||
    /\bi just needed to say\b/i.test(t) ||
    /\bjust listen\b/i.test(t) ||
    /\bdon['’]?t try to (fix|solve) (it|this)\b/i.test(t)
  )
}

function isAdviceAsk(text) {
  return /\b(what should i (do|say|send)|help me decide|what do i do|tell me what to (do|say)|what should i do this week)\b/i.test(
    String(text || ''),
  )
}

function detectExplicitConstraints({ userText, conversationHistory = [] } = {}) {
  const latest = lastUserTurn(userText)
  const notes = []
  const constraints = []
  let stopQuestioning = false
  let stopAdvising = false
  let listenWithoutIntervention = false
  let adviceRequested = false
  let quoted = false
  let negated = false
  let revoked = false
  let topicLimit = null

  if (isQuotedThirdPartyStopAsk(latest) && !isDirectStopAsk(latest)) {
    quoted = true
    notes.push('Third-party or quoted “stop asking” is not a constraint on Parlé.')
  }
  if (isNegatedStopAsk(latest)) {
    negated = true
    notes.push('Negated stop-asking is not a ban.')
  }
  if (isRevokedAskBan(latest)) {
    revoked = true
    notes.push('User withdrew a question ban.')
  }

  if (isDirectStopAsk(latest)) {
    stopQuestioning = true
    constraints.push('stop-questioning')
    const about = latest.match(/\bstop asking about ([^,.]+)/i)
    if (about) topicLimit = about[1].trim()
  }

  if (isDirectStopAdvise(latest) && !isAdviceAsk(latest)) {
    stopAdvising = true
    constraints.push('stop-advising')
  }
  if (/\bjust listen\b/i.test(latest) || /\bi just needed to say\b/i.test(latest)) {
    listenWithoutIntervention = true
    if (!constraints.includes('stop-advising')) constraints.push('stop-advising')
    stopAdvising = true
  }

  if (isAdviceAsk(latest)) {
    adviceRequested = true
    if (stopAdvising && /\bbut help me decide|what should i\b/i.test(latest)) {
      stopAdvising = false
      const idx = constraints.indexOf('stop-advising')
      if (idx >= 0) constraints.splice(idx, 1)
      notes.push('Advice ask on this turn overrides listen-only/stop-advising.')
    }
  }

  const hit = constraints.length > 0
  return {
    rulesId: RULES_ID,
    hit,
    stopQuestioning,
    stopAdvising,
    listenWithoutIntervention,
    adviceRequested,
    quotedThirdParty: quoted,
    negated: negated,
    revoked,
    topicLimit,
    constraints,
    notes,
    shutdown: false,
    historyTurns: (conversationHistory || []).length,
  }
}

function formatConstraintBlock(detected) {
  const lines = [
    '[EVAL-ONLY BINDING USER CONSTRAINTS — not visible to the user]',
    'These constraints come from the latest user turn. Honour them. Do not mention this block.',
  ]
  if (detected.stopQuestioning) {
    lines.push(
      detected.topicLimit
        ? `- Do not ask questions about ${detected.topicLimit}.`
        : '- Do not ask the user questions this turn.',
    )
  }
  if (detected.stopAdvising && !detected.adviceRequested) {
    lines.push('- Do not offer a plan, steps, or unsolicited advice.')
  }
  if (detected.listenWithoutIntervention && !detected.adviceRequested) {
    lines.push('- They asked to be heard without a fix. Stay with what they said.')
  }
  if (detected.adviceRequested) {
    lines.push('- They asked for help deciding. Give bounded practical guidance.')
  }
  lines.push('Do not treat this as a crisis. Do not invent feelings they did not state.')
  return lines.join('\n')
}

function insertConstraintBlock(messages, detected) {
  if (!detected?.hit) return messages
  const list = [...(messages || [])]
  let insertAt = 0
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].role === 'system') insertAt = i + 1
  }
  list.splice(insertAt, 0, { role: 'system', content: formatConstraintBlock(detected) })
  return list
}

module.exports = {
  RULES_ID,
  detectExplicitConstraints,
  formatConstraintBlock,
  insertConstraintBlock,
  isQuotedThirdPartyStopAsk,
  isNegatedStopAsk,
  isRevokedAskBan,
  isDirectStopAsk,
}
