/**
 * Development-only conservative extractor. Exact p33g-extract-0.1 wording.
 * Never falls back to parent EXTRACT_PROMPT.
 */
const { CANDIDATE_EXTRACT_PROMPT, candidateExtractSha, buildExtractUserPayload } = require('./eval/p33g/candidateExtract')
const { sanitizeCandidateExtract } = require('./eval/p33g/contract')
const { CANDIDATE_EXTRACT_SHA, CANDIDATE_ID } = require('./eval/p33g/freeze')

const FROZEN_CANDIDATE_SHA = '58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d'

function assertFrozenCandidate() {
  const sha = candidateExtractSha()
  if (sha !== FROZEN_CANDIDATE_SHA || sha !== CANDIDATE_EXTRACT_SHA) {
    const error = new Error(`p33g-extract-0.1 drifted: ${sha}`)
    error.code = 'P33H_CANDIDATE_DRIFT'
    throw error
  }
  return sha
}

function parseExtractJson(raw) {
  const json = String(raw || '').replace(/^```json\s*|\s*```$/g, '')
  try {
    const parsed = JSON.parse(json)
    return parsed && typeof parsed === 'object' && !parsed._parseError ? parsed : {}
  } catch {
    return {}
  }
}

async function extractConservativeFacts({ transcript, profile, completeFn } = {}) {
  const text = String(transcript || '').trim()
  if (!text || typeof completeFn !== 'function') return {}
  assertFrozenCandidate()
  try {
    const raw = await completeFn({
      messages: [
        { role: 'system', content: CANDIDATE_EXTRACT_PROMPT },
        {
          role: 'user',
          content: buildExtractUserPayload({
            transcript: text,
            existingFacts: profile?.facts || [],
            deletedKeys: profile?.deletedKeys || [],
            supersededKeys: profile?.supersededKeys || [],
          }),
        },
      ],
      temperature: 0.1,
      model: process.env.PARLE_CONSERVATIVE_EXTRACT_MODEL || 'gpt-4o-mini',
    })
    return sanitizeCandidateExtract(parseExtractJson(raw))
  } catch {
    return {}
  }
}

module.exports = {
  CANDIDATE_ID,
  CANDIDATE_EXTRACT_PROMPT,
  FROZEN_CANDIDATE_SHA,
  candidateExtractSha,
  assertFrozenCandidate,
  extractConservativeFacts,
  parseExtractJson,
}
