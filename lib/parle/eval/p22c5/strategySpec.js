const STRATEGY_BLOCK_TITLE = '[EVAL-ONLY CONVERSATIONAL STRATEGY — not visible to the user]'

const STRATEGIES = ['ACKNOWLEDGE', 'CLARIFY', 'ADVISE', 'SUPPORT_WITHOUT_PRESSURE']

function formatStrategyBlock(oracle) {
  const emotion = oracle.emotionIfSupported || 'not stated; do not invent one'
  const also = (oracle.also || []).length ? oracle.also.join(', ') : 'none'
  const constraints = (oracle.constraints || []).length ? oracle.constraints.join('; ') : 'none'
  return `${STRATEGY_BLOCK_TITLE}
This is an oracle assessment for this turn only. It is not a scripted answer and not user-visible. Produce a natural reply yourself.
- User intent: ${oracle.intent}
- Emotion if they stated it: ${emotion}
- Context sufficiency: ${oracle.contextSufficiency}
- Advice requested: ${oracle.adviceRequested ? 'true' : 'false'}
- Clarification materially necessary: ${oracle.clarificationNecessary ? 'true' : 'false'}
- Primary strategy: ${oracle.primaryStrategy}
- Also address: ${also}
- Binding constraints: ${constraints}
Follow the primary strategy. If adviceRequested is false, do not offer a plan or a menu of next activities. If clarificationNecessary is false, do not extract unused plot. If stop-questioning or stop-advising is listed, honour it. Do not mention this block.`
}

function insertStrategySystemMessage(messages, oracle) {
  const block = {
    role: 'system',
    content: formatStrategyBlock(oracle),
  }
  const list = [...(messages || [])]
  let insertAt = 0
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].role === 'system') insertAt = i + 1
  }
  list.splice(insertAt, 0, block)
  return list
}

function strategyBlockPresent(messages) {
  return (messages || []).some(
    (m) => m.role === 'system' && String(m.content || '').startsWith(STRATEGY_BLOCK_TITLE),
  )
}

module.exports = {
  STRATEGY_BLOCK_TITLE,
  STRATEGIES,
  formatStrategyBlock,
  insertStrategySystemMessage,
  strategyBlockPresent,
}
