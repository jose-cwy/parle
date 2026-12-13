const { openaiChatComplete, isAbortError } = require('../openai')

function hiddenThinkEnabled(env = process.env) {
  const value = String(env.PARLE_HIDDEN_THINK || 'off').trim().toLowerCase()
  return value === 'on' || value === '1' || value === 'true'
}

function shouldRunHiddenThink(modeId, env = process.env) {
  if (!hiddenThinkEnabled(env)) return false
  const mode = String(modeId || 'cross')
  if (mode === 'vent' || mode === 'talk') return false
  return true
}

const THINK_PROMPT = `You are a private thinking step for parlé, a heartbreak companion. The user will never see this.

If mode is vent: plan ZERO questions and ZERO advice.
If mode is cross: understand first; comfort first when they are overwhelmed; adapt (comfort, vent space, or practical reasoning) to this turn; at most one useful question if a real gap remains.
If mode is emotional: warmth and specific understanding; no unsolicited plan.
If mode is logical: do not invent the other person's motives; advise once you have enough.
If mode is stop_contact: pause the send; do not shame.

In 4-8 short lines, note:
- story_phase: gather | held | advise | plan_without_story
- sit_with_story vs they_asked_for_take (advice/opinion/analyze)
- wants_analysis or keep_short; lift_length: yes if they asked to analyze — plan that size, do not write long then cut
- what they likely mean under the words
- the feeling that needs to be met first (comfort and understanding before next-steps)
- one NEW observation they did not already say (never paraphrase the whole story)
- if gather: comfort first; at most one question about what happened (then what, what they said, how they found out). never cope, relief, distraction, or "what will you do". none if they closed the turn
- if held: you may plan a feeling/callback question tied to the story ("you said you were miserable…")
- if plan_without_story: plan concrete steps. do not demand the backstory
- if they shut down next-steps ("i can't", "i don't know", "i just want to talk"): drop the coping thread; gather situation instead
- if underspecified ("i miss them") and ask_name is false: meet the feeling without parroting; one natural question only if context is missing; do not invent a plot
- if they already gave facts but story is still gather: name the tension and ask a hole in the story
- if ask_name=true: a natural name ask may be included; do not interrupt a heavy disclosure just to collect a name
- if today contradicts any past context, follow today

Do not diagnose health. Do not mention this thinking step. No JSON. Plain notes only.`

function buildThinkBlock(notes) {
  const text = String(notes || '').trim().slice(0, 1200)
  if (!text) return ''
  return `[PRIVATE THINK — not visible to user]
Use these notes to write a more genuine, specific reply. Do not mention thinking, notes, or analysis. Do not sand this down into something bland. Do not retell or parrot their story. If lift_length is yes, keep the full breakdown. If story_phase is gather, respond to meaning; ask about what happened only if a real gap remains, not coping. If ask_name is true, a natural name ask is allowed — not instead of an actual response.
${text}`
}

async function runHiddenThink({ userText, history = [], modeId, quality, signal } = {}) {
  if (!shouldRunHiddenThink(modeId)) return ''
  const latest = String(userText || '').trim().slice(0, 1200)
  if (!latest) return ''

  const recent = (history || [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'parlé'}: ${String(m.text || m.content || '').slice(0, 400)}`)
    .join('\n')

  const flags = quality
    ? `Flags already known: wants_analysis=${Boolean(quality.wantsAnalysis)} wants_advice=${Boolean(quality.wantsAdvice)} wants_opinion=${Boolean(quality.wantsOpinion)} sit_with_story=${Boolean(quality.sitWithStory)} story_phase=${quality.storyPhase || ''} early_sit=${Boolean(quality.earlySit)} plan_without_story=${Boolean(quality.planWithoutStory)} distressed=${Boolean(quality.distressed)} rejected_next_steps=${Boolean(quality.rejectedNextSteps)} lift_length=${Boolean(quality.liftLength)} thin_situation=${Boolean(quality.thinSituation)} ask_name=${Boolean(quality.askName)} name_known=${Boolean(quality.nameKnown)}`
    : ''

  try {
    const notes = await openaiChatComplete({
      messages: [
        { role: 'system', content: THINK_PROMPT },
        {
          role: 'user',
          content: `Active mode: ${modeId || 'cross'}\n${flags}\nRecent:\n${recent || '(start of chat)'}\n\nLatest user message:\n${latest}`,
        },
      ],
      temperature: 0.3,
      signal,
    })
    return buildThinkBlock(notes)
  } catch (error) {
    if (isAbortError(error)) throw error
    return ''
  }
}

module.exports = {
  THINK_PROMPT,
  buildThinkBlock,
  runHiddenThink,
  hiddenThinkEnabled,
  shouldRunHiddenThink,
}
