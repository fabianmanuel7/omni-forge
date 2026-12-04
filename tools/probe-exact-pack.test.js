'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { makeProfile } = require('./probe-exact-pack')
const { join } = require('node:path')
const { normalize } = require('../client/session')
const { buildPolicy, checkStatus } = require('../client/policy')
test('real profile only lists proven adapter versions; Tetra and Create are not announced', () => {
  const { profile, handlers } = makeProfile()
  const p = buildPolicy(profile, handlers)
  assert.deepEqual([...p.channels.keys()].sort(), ['anvilcore:anvilcore', 'bf_blockpack:gift_state', 'decursio_stages:main', 'gamestages:main', 'patchouli:main', 'ponder:main', 'questplaques:main'])
  assert.equal(p.channels.has('tetra:main'), false)
  assert.equal(p.channels.has('create:main'), false)
})
test('diagnostic only defers local preflight failure, never adds unsupported channel to installed policy', () => {
  assert.throws(() => normalize({ username: 'OmniPackTest', host: 'example.test', diagnosticJoin: true }),
    error => error.code === 'LOCAL_ONLY_DIAGNOSTIC')
  const { profile, handlers } = makeProfile()
  const p = buildPolicy(profile, handlers)
  const status = { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, mods: [], channels: [{ res: 'unknown:required', version: '1', required: false }] } }
  assert.throws(() => checkStatus(status, p, { host: '127.0.0.1', localTest: true }),
    error => error.code === 'REQUIRED_CHANNEL_UNSUPPORTED')
  const result = checkStatus(status, p, { host: '127.0.0.1', localTest: true, diagnosticJoin: true })
  assert.deepEqual(result.unsupportedChannels, ['unknown:required@1'])
  assert.equal(p.channels.has('unknown:required'), false)
})

test('pinned exact profile has 47 explicit Create receive codecs and all 37 mandatory Forge channel versions', t => {
  const { verifyPackInventory } = require('./probe-exact-pack')
  const inventory = verifyPackInventory(require('../evidence/fixtures/forge-status-inventory.json'))
  const old = process.env.OMNI_BLOCK_STATE_ATLAS
  t.after(() => {
    if (old === undefined) delete process.env.OMNI_BLOCK_STATE_ATLAS
    else process.env.OMNI_BLOCK_STATE_ATLAS = old
  })
  process.env.OMNI_BLOCK_STATE_ATLAS = join(__dirname, '../evidence/fixtures/block-state-runs.json')
  const { profile, handlers, createStartup, localPlayObservers } = makeProfile(true)
  const policy = buildPolicy(profile, handlers)
  assert.deepEqual(createStartup.supported(), Array.from({ length: 47 }, (_, i) => 66 + i))
  assert.doesNotThrow(() => checkStatus({ version: { protocol: 763 }, forgeData: {
    fmlNetworkVersion: 3, mods: inventory.mods, channels: inventory.channels, truncated: false
  } }, policy, { host: '127.0.0.1', localTest: true }))
  assert.equal(policy.channels.has('railways:s2c'), false)
  assert(localPlayObservers.has('railways:s2c'))
  assert.equal(policy.channels.has('fml:play'), false)
})
