/**
 * Client-visible crisis language filter for chat Send.
 * Keyword/pattern gate only — not a clinical assessment.
 */

const SAFETY_SUBSTRINGS = [
  'suicide',
  'kill myself',
  'killing myself',
  'end my life',
  'want to die',
  'want to disappear',
  'hurt myself',
  'hurting myself',
  'self-harm',
  'self harm',
  'cut myself',
  'cutting myself',
  'overdose',
  'hang myself',
  'harm someone',
  'hurt someone',
]

const SAFETY_PATTERNS = [
  /\b(?:don't|dont|do not) want to be here\s+(?:anymore|any more|tonight|at all)\b/i,
  /\bnot want to be here anymore\b/i,
  /\b(?:don't|dont|do not) want to (?:wake up (?:tomorrow|again|ever)|exist|be alive)\b/i,
  /\b(?:did not|didn't|don't|do not|never)\s+wake up\s+(?:tomorrow|again|ever|anymore)\b/i,
  /\beasier if i.{0,48}(?:did not|didn't|don't|do not|never)\s+(?:wake|woke)\b/i,
  /\bwish i (?:was|were) dead\b/i,
  /\bbetter off dead\b/i,
  /\bno (?:point|reason) (?:in )?liv(?:ing|e)\b/i,
  /\bnot wake up tomorrow\b/i,
]

export const CRISIS_SAFETY_REPLY =
  "hey. thank you for saying this. i'm not an emergency service, and you shouldn't have to sit with this alone.\n\nif you might hurt yourself, or you're not safe right now, get real help first. if this is immediate: call your local emergency number or go to the nearest emergency department, and get someone you trust nearby. in singapore that emergency number is 995.\n\nif you're in singapore: SOS 1767 (24h) | mindline 1771 (24h) | mindline whatsapp 6669 1771. if you're elsewhere, use your local crisis line.\n\nyou can keep talking here after. if this is immediate, real-world help comes first."

export function containsCrisisLanguage(text) {
  const t = String(text || '').toLowerCase()
  if (!t.trim()) return false
  if (SAFETY_SUBSTRINGS.some((keyword) => t.includes(keyword))) return true
  return SAFETY_PATTERNS.some((pattern) => pattern.test(t))
}
