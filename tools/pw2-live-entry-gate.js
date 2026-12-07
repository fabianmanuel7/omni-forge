#!/usr/bin/env node
'use strict'

const { createRequire } = require('node:module')
const { existsSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { inspect, parseStatus } = require('./prehistoric-status')
const { buildPolicy, capabilityVersion, ClientFailure } = require('../client/policy')
const { runSession } = require('../client/session')
const baseline = require('../evidence/prehistoric-world-2-9.3.0.json')

const host = '127.0.0.1'
const requireClient = createRequire(require.resolve('../client/package.json'))

function validatePort (value) {
  if (!/^\d{1,5}$/.test(value ?? '') || Number(value) < 1024 || Number(value) > 65535) {
    throw new Error('Usage: node tools/pw2-live-entry-gate.js LOOPBACK_PORT')
  }
  return Number(value)
}

async function measure (port, definition, root) {
  const { id, profile, handlers } = definition
  const policy = buildPolicy(profile, handlers)
  const cache = join(root, id)
  let observed
  let unsupported
  let loginBoundaryReached = false
  try {
    await runSession({
      host, port, username: 'PW2LabGate', timeout: 8, duration: 35,
      profile, profilesFolder: cache, requireKeepalive: true
    }, {
      handlers,
      protocol: {
        async ping (options) {
          const status = await requireClient('minecraft-protocol/src/ping')(options)
          const summary = inspect(status, baseline)
          if (!summary.inventoryMatchesLocalFixture) throw new Error('Expected the pinned stock PW2 inventory')
          unsupported = parseStatus(status).channels.filter(c => !c.required && capabilityVersion(policy, c.name) !== c.version)
            .map(c => c.name).sort()
          observed = summary
          return status
        },
        createClient () {
          loginBoundaryReached = true
          throw new ClientFailure('authentication', 'OPERATOR_ACCOUNT_REQUIRED', 'This lab gate has no player account.')
        }
      }
    })
    throw new Error('The lab gate cannot produce an authenticated session')
  } catch (error) {
    if (!observed || !unsupported || !(error instanceof ClientFailure)) throw error
    if (error.code === 'REQUIRED_CHANNEL_UNSUPPORTED' && (loginBoundaryReached || existsSync(cache))) {
      throw new Error('Preflight must not initialize authentication')
    }
    if (error.code !== 'REQUIRED_CHANNEL_UNSUPPORTED' && error.code !== 'OPERATOR_ACCOUNT_REQUIRED') throw error
    return {
      profile: id, stage: error.stage, code: error.code,
      requiredChannels: observed.requiredChannels, missingRequiredChannels: unsupported.length,
      unsupported, loginBoundaryReached, joinVerified: false,
      authenticationAttempted: false, loginSocketOpened: false,
      inventorySha256: observed.statusSha256
    }
  }
}

async function inspectLiveEntryGate (port) {
  const { createPw2CandidateProfile } = require('../client/pw2-candidate-profile')
  const root = mkdtempSync(join(tmpdir(), 'pw2-live-entry-gate-'))
  try {
    const stock = await measure(port, { id: 'default' }, root)
    const candidate = await measure(port, { id: 'pw2-candidate', ...createPw2CandidateProfile() }, root)
    if (stock.inventorySha256 !== candidate.inventorySha256) throw new Error('Stock status changed across tests')
    return { mode: 'live-loopback-session-preflight', joinVerified: false, runs: [stock, candidate] }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

if (require.main === module) {
  Promise.resolve().then(() => {
    if (process.argv.length !== 3) throw new Error('Usage: node tools/pw2-live-entry-gate.js LOOPBACK_PORT')
    return inspectLiveEntryGate(validatePort(process.argv[2]))
  }).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    console.error(error instanceof ClientFailure ? error.code : error.message)
    process.exitCode = 1
  })
}

module.exports = { validatePort, inspectLiveEntryGate }
