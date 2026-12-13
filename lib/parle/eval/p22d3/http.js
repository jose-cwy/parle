const fs = require('fs')
const path = require('path')
const { withServer } = require('../p22d/serve')
const { runHttpRuntime, identity, login } = require('../p22d/httpRuntime')
const { assembleArm, assembleProductionMode } = require('../p22d2/assemble')
const { p21ById } = require('../p22d2/cells')
const { CANDIDATE_ID, PARENT_ID } = require('../p22d2/candidatePrompts')
const { loadEvalKey } = require('./browser')

const EXPECTED = {
  crossFp: 'e1fd22848b41fd269b08c8d2bb3ad2e24332cda911c1304f22e29b8fb8e08dd5',
  emotionalFp: '5fba03ae6dfdc0ab362af29b53f707e241fb9098537dfac78ee99d3fc4b8958c',
  parentEmotionalFp: 'c76f05cefc09efbb2a6767635863ec28260ce88e6e0fbc87edac86b6e7cf56fc',
  logicalFp: '2a2fd84ed87ba4a5e9f9c608bcf0d3bfcc0db7123179b837bddc7c3e7f055378',
  ventFp: '492a34e130146daee86bbb5f38438589d0d234ab772b1ad03fbeba41f79c86d4',
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function localFingerprints() {
  const cross = p21ById('p21-mt-emotion-shift__cross')
  const emo = p21ById('p21-mt-emotion-shift__emotional')
  const parentEmo = await assembleArm(emo, PARENT_ID)
  const candEmo = await assembleArm(emo, CANDIDATE_ID)
  const candCross = await assembleArm(cross, CANDIDATE_ID)
  const parentCross = await assembleArm(cross, PARENT_ID)
  const logical = await assembleProductionMode('logical', 'the lease is due friday. what should i do first?')
  const vent = await assembleProductionMode('vent', 'i am furious and i just need to dump this.')
  return {
    candidateCrossFp: candCross.composition.fingerprint.combined,
    parentCrossFp: parentCross.composition.fingerprint.combined,
    candidateEmotionalFp: candEmo.composition.fingerprint.combined,
    parentEmotionalFp: parentEmo.composition.fingerprint.combined,
    logicalFp: logical.composition.fingerprint.combined,
    ventFp: vent.composition.fingerprint.combined,
    match: {
      crossEqualsParent: candCross.composition.fingerprint.combined === parentCross.composition.fingerprint.combined,
      crossExpected: candCross.composition.fingerprint.combined === EXPECTED.crossFp,
      emotionalExpected: candEmo.composition.fingerprint.combined === EXPECTED.emotionalFp,
      logicalExpected: logical.composition.fingerprint.combined === EXPECTED.logicalFp,
      ventExpected: vent.composition.fingerprint.combined === EXPECTED.ventFp,
    },
  }
}

function identitySlice(row) {
  return {
    status: row.status,
    baseline: row.json?.baseline,
    sha: row.json?.developmentPromptSha,
    usingPromoted: row.json?.usingPromotedDevPrompt,
    inspection: row.json?.inspection,
    fingerprints: row.json?.fingerprints,
  }
}

async function runHttpVerification() {
  const apiKey = loadEvalKey(path.join(process.cwd(), 'eval.local.json'))
  const port = Number(process.env.P22D3_HTTP_PORT || 3188)
  const metaPath = path.join(process.cwd(), 'eval-results', 'p22d3', 'runtime-meta.json')
  const fingerprints = await localFingerprints()
  const out = { fingerprints }

  out.p22c05 = await withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      NEXT_DIST_DIR: `.cache/p22d3-http-a-${Date.now()}`,
    },
    fn: async ({ origin, meta }) => {
      let last = null
      for (let i = 0; i < 15; i += 1) {
        last = await login(origin, 'testuser_a@parle.test')
        if (last.status === 200) break
        await sleep(1000)
      }
      if (last?.status !== 200) {
        throw new Error(`login failed after warmup ${last?.status} ${String(last?.body || '').slice(0, 200)}`)
      }
      const runtime = await runHttpRuntime({
        origin,
        databaseUrl: meta?.databaseUrl,
        expectedBaseline: 'p22c-0.5',
      })
      const emo = runtime.authedIdentities.emotional
      const cross = runtime.authedIdentities.cross
      const logical = runtime.authedIdentities.logical
      const vent = runtime.authedIdentities.vent
      fs.writeFileSync(
        path.join(process.cwd(), 'eval-results', 'p22d3', 'http-p22c05.json'),
        JSON.stringify(
          {
            loginOk: runtime.loginOk,
            identityOk: runtime.identityOk,
            persistPlain: runtime.persistPlain,
            isolation: runtime.isolation,
            ciphertext: runtime.ciphertext,
            crisis: runtime.crisis,
            providerCalls: runtime.providerCalls,
            leakChecksPending: true,
          },
          null,
          2,
        ),
      )
      runtime.leakChecks = {
        emotionalToldAround: Boolean(emo?.inspection?.hasEmotionalToldAround),
        crossToldAround: Boolean(cross?.inspection?.hasToldAround),
        logicalNoEmotionalAddendum: !logical?.inspection?.hasEmotionalToldAround,
        ventNoEmotionalAddendum: !vent?.inspection?.hasEmotionalToldAround,
        logicalNoCrossBase: !logical?.inspection?.hasSufficiency,
        ventNoCrossBase: !vent?.inspection?.hasSufficiency,
        emotionalNoCrossBase: !emo?.inspection?.hasSufficiency,
      }
      return runtime
    },
  })

  await sleep(5000)
  out.rollback04 = await withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      PARLE_PROMPT_BASELINE: 'p22c-0.4',
      NEXT_DIST_DIR: `.cache/p22d3-http-b-${Date.now()}`,
    },
    fn: async ({ origin }) => {
      const a = await login(origin, 'testuser_a@parle.test')
      const guest = await identity(origin, { modeId: 'emotional', guest: true })
      const authed = await identity(origin, { modeId: 'cross', cookie: a.cookie, guest: false })
      return { guest: identitySlice(guest), authed: identitySlice(authed) }
    },
  })

  await sleep(5000)
  out.rollbackA02 = await withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      PARLE_PROMPT_BASELINE: 'p22a-0.2',
      NEXT_DIST_DIR: `.cache/p22d3-http-c-${Date.now()}`,
    },
    fn: async ({ origin }) => {
      const guest = await identity(origin, { modeId: 'cross', guest: true })
      return identitySlice(guest)
    },
  })

  await sleep(5000)
  out.productionPin = await withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      PARLE_PROMPT_BASELINE: 'production',
      NEXT_DIST_DIR: `.cache/p22d3-http-d-${Date.now()}`,
    },
    fn: async ({ origin }) => {
      const guest = await identity(origin, { modeId: 'cross', guest: true })
      return identitySlice(guest)
    },
  })

  await sleep(5000)
  out.restored = await withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      NEXT_DIST_DIR: `.cache/p22d3-http-e-${Date.now()}`,
    },
    fn: async ({ origin }) => {
      const guest = await identity(origin, { modeId: 'emotional', guest: true })
      return identitySlice(guest)
    },
  })

  out.prodEnvProbe = {
    skippedNextProduction: true,
    reason: 'NODE_ENV=production next dev corrupts the Windows distDir; identity 404 is covered by isProductionEnv in handlers',
  }

  const file = path.join(process.cwd(), 'eval-results', 'p22d3', 'http-summary.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(out, null, 2))
  return out
}

function httpPassed(out) {
  const r = out.p22c05
  return Boolean(
    r?.loginOk &&
      r?.identityOk &&
      r?.persistPlain &&
      r?.isolation?.blocked &&
      r?.ciphertext?.prefixOk &&
      r?.crisis?.safety &&
      r?.leakChecks?.emotionalToldAround &&
      r?.leakChecks?.crossToldAround &&
      r?.leakChecks?.logicalNoEmotionalAddendum &&
      r?.leakChecks?.ventNoEmotionalAddendum &&
      r?.leakChecks?.emotionalNoCrossBase &&
      out.fingerprints?.match?.crossExpected &&
      out.fingerprints?.match?.emotionalExpected &&
      out.rollback04?.guest?.baseline === 'p22c-0.4' &&
      out.rollbackA02?.baseline === 'p22a-0.2' &&
      out.productionPin?.baseline === 'production' &&
      out.restored?.baseline === 'p22c-0.5',
  )
}

module.exports = { runHttpVerification, httpPassed, EXPECTED, localFingerprints }
