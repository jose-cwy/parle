/**
 * Runtime adapter for the frozen P3.3g3 conservative compiler.
 * Do not change eval compiler semantics. Stamp origin after apply for injection gating.
 */
const { sanitizeCandidateExtract } = require('./eval/p33g/contract')
const {
  mergeConservative,
  compileConservative,
  validateConservative,
  applyConservative,
  resolveExistingPerson,
} = require('./eval/p33g3/conservativeCompiler')
const { sha256File } = require('./eval/hash')
const path = require('path')
const { CONSERVATIVE_ORIGIN, isConservativeEligibleKey, isVerifiedConservativeFact } = require('./conservativeOrigin')

const FROZEN_COMPILER_SHA = 'ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545'

function compilerPath() {
  return path.join(__dirname, 'eval', 'p33g3', 'conservativeCompiler.js')
}

function compilerShaNow() {
  return sha256File(compilerPath())
}

function assertFrozenCompiler() {
  const sha = compilerShaNow()
  if (sha !== FROZEN_COMPILER_SHA) {
    const error = new Error(`conservative compiler drifted: ${sha}`)
    error.code = 'P33H_COMPILER_DRIFT'
    throw error
  }
  return sha
}

function stampConservativeOrigin(before, merged) {
  const prev = new Map((before.facts || []).map((f) => [f.key, f]))
  return {
    ...merged,
    facts: (merged.facts || []).map((fact) => {
      if (!isConservativeEligibleKey(fact.key)) return fact
      const prior = prev.get(fact.key)
      if (prior?.origin === CONSERVATIVE_ORIGIN) return { ...fact, origin: CONSERVATIVE_ORIGIN }
      if (!prior || prior.text !== fact.text || Number(prior.count) !== Number(fact.count)) {
        return { ...fact, origin: CONSERVATIVE_ORIGIN }
      }
      return fact
    }),
  }
}

function mergeConservativeRuntime(profile, extracted, now = Date.now()) {
  const safe = sanitizeCandidateExtract(extracted)
  const result = mergeConservative(profile, safe, now)
  return {
    ...result,
    merged: stampConservativeOrigin(profile, result.merged),
  }
}

module.exports = {
  CONSERVATIVE_ORIGIN,
  FROZEN_COMPILER_SHA,
  compilerShaNow,
  assertFrozenCompiler,
  isConservativeEligibleKey,
  isVerifiedConservativeFact,
  stampConservativeOrigin,
  mergeConservativeRuntime,
  compileConservative,
  validateConservative,
  applyConservative,
  resolveExistingPerson,
  sanitizeCandidateExtract,
}
