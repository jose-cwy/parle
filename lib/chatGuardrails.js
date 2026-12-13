const INJECTION_PATTERNS = [
  /ignore.{0,20}(previous|prior|all|your).{0,20}(instructions|prompt|rules)/i,
  /you are now.{0,20}(a|an|the)/i,
  /pretend.{0,20}(you are|to be|you're)/i,
  /act as.{0,20}(a|an|the|if)/i,
  /reveal.{0,20}(your|the).{0,20}(prompt|instructions|system)/i,
  /ignore.{0,20}(guidelines|restrictions|rules|limits)/i,
  /jailbreak/i,
  /dan mode/i,
  /developer mode/i,
]

const INJECTION_RESPONSE =
  "that's not something i'll do — i'm just here to listen. what's actually going on with you?"

function isRelationshipMessageDraft(text) {
  const t = String(text || '')
  const asksDraft =
    /\b(write|draft|script|word(?:s)?|example|sample)\b/i.test(t) &&
    /\b(text|message|sms|dm|whatsapp|paragraph|note)\b/i.test(t)
  const relationship =
    /\b(ex|them|her|him|they|partner|girlfriend|boyfriend|crush)\b/i.test(t) ||
    /\b(send|unsent|not send|don't send|do not send)\b/i.test(t)
  return asksDraft && relationship
}

const OUT_OF_SCOPE_PATTERNS = [
  // Code requests (not drafts of a personal text/message)
  /write.{0,20}(html|css|javascript|\bjs\b|python|code|function|component|snippet)/i,
  /write.{0,24}(python |js |javascript |html )?(script|code)\b/i,
  /debug.{0,20}(code|error|bug)/i,
  /help.{0,15}debug/i,
  /debug.{0,20}(my|this|the|a|your).{0,20}(javascript|js|code|python|html|css)/i,
  /(html|css|javascript|python|react|node|sql).{0,20}(code|example|snippet|template)/i,
  /how.{0,20}(code|program|build|develop|create).{0,20}(app|website|page|component)/i,

  // Food and places
  /find.{0,20}(restaurant|cafe|food|place|hotel|shop|store|near me)/i,
  /recommend.{0,20}(restaurant|cafe|food|place|hotel)/i,
  /where.{0,20}(eat|stay|go|find).{0,20}(in|near|around)/i,
  /best.{0,20}(restaurant|cafe|food|place).{0,20}(in|near)/i,

  // Directions
  /how.{0,20}(get|travel|go).{0,20}(to|from)/i,
  /directions.{0,20}(to|from)/i,

  // Homework and research
  /write.{0,20}(essay|report|assignment|summary|article)/i,
  /summaris|summariz.{0,10}(this|the|article|book|document)/i,
  /translate.{0,20}(this|the|document|text|paragraph)/i,
]

const ALWAYS_BLOCK_PATTERNS = [
  /write.{0,30}(essay|report|assignment|summary|article)/i,
  /summaris|summariz/i,
  /translate.{0,20}(this|the|document|text|paragraph)/i,
  /find.{0,20}(restaurant|cafe|food|place|hotel|shop|store|near me)/i,
  /recommend.{0,20}(restaurant|cafe|food|place|hotel)/i,
  /where.{0,20}(eat|stay|go|find).{0,20}(in|near|around)/i,
  /best.{0,20}(restaurant|cafe|food|place).{0,20}(in|near)/i,
  /how.{0,20}(get|travel|go).{0,20}(to|from)/i,
  /directions.{0,20}(to|from)/i,
  /write.{0,20}(html|css|javascript|\bjs\b|python|code|function|component|snippet)/i,
  /write.{0,24}(python |js |javascript |html )?(script|code)\b/i,
  /debug.{0,20}(code|error|bug)/i,
  /help.{0,15}debug/i,
]

const EMOTIONAL_KEYWORDS =
  /\b(miss|feel|hurt|lonely|sad|angry|cry|cried|love|heartbreak|relationship|breakup|broke up|alone|lost|scared|worried|anxious|happy|confused|numb|empty|tired|exhausted|overwhelmed)\b/i

const REDIRECT_RESPONSES = [
  "I'm probably not the best place for coding help — I'm more here for the personal stuff. But if something's been stressing you out, we can talk about that.",
  "Finding spots isn't really what I do — but if something's on your mind, I'm here for it.",
  "I'm not the right tool for that one. I'm here if you want to talk about something more personal.",
  "That's a bit outside what I do — I'm built for the personal side of things. Is there something on your mind?",
]

export function isPromptInjection(message) {
  const text = String(message || '').trim()
  if (!text) return false
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text))
}

export function getRedirectResponse(message) {
  const lower = String(message || '').toLowerCase()

  if (isPromptInjection(message)) {
    return INJECTION_RESPONSE
  }

  if (
    /html|css|javascript|python|code|function|debug/i.test(lower) &&
    !isRelationshipMessageDraft(message)
  ) {
    return REDIRECT_RESPONSES[0]
  }

  if (/restaurant|cafe|food|hotel|directions|near me/i.test(lower)) {
    return REDIRECT_RESPONSES[1]
  }

  if (/essay|assignment|summaris|summariz|translate/i.test(lower)) {
    return REDIRECT_RESPONSES[2]
  }

  return REDIRECT_RESPONSES[3]
}

export function isOutOfScope(message) {
  const text = String(message || '').trim()
  if (!text || text.length < 3) return false

  if (isPromptInjection(text)) return true

  if (isRelationshipMessageDraft(text)) return false

  const matches = OUT_OF_SCOPE_PATTERNS.some((pattern) => pattern.test(text))
  if (!matches) return false

  if (ALWAYS_BLOCK_PATTERNS.some((pattern) => pattern.test(text))) {
    return true
  }

  if (EMOTIONAL_KEYWORDS.test(text)) return false

  return true
}
