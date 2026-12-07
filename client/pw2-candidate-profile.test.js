'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createPw2CandidateProfile, verifyPw2CandidateInventory } = require('./pw2-candidate-profile')
const { buildPolicy, capabilityVersion, checkStatus } = require('./policy')
const { runSession } = require('./session')
const stock = require('../evidence/prehistoric-world-2-9.3.0.json')

const inventory = () => ({
  protocol: 763, fml: 3, truncated: false,
  mods: stock.inventory.mods.map(([id, version]) => ({ id, version })),
  channels: stock.inventory.channels.map(([name, version, required]) => ({ name, version, required }))
})
const response = inv => ({ version: { protocol: 763 }, forgeData: { ...inv, fmlNetworkVersion: 3 } })
const candidate = () => {
  const { profile, handlers } = createPw2CandidateProfile()
  return buildPolicy(profile, handlers)
}

test('exact stock inventory is order independent but rejects drift, partial and malformed input', () => {
  const good = inventory()
  good.channels.reverse()
  good.mods.reverse()
  assert.equal(verifyPw2CandidateInventory(good), stock.statusSha256)
  for (const change of [
    x => { x.protocol = 762 }, x => { x.fml = 4 }, x => { x.truncated = true },
    x => { x.mods.pop() }, x => { x.channels[0] = null },
    x => { delete x.mods[0].version }, x => { x.channels[0].required = !x.channels[0].required },
    x => { x.mods[1] = x.mods[0] }, x => { x.channels[0].version += '-wrong' }
  ]) {
    const bad = inventory()
    change(bad)
    assert.throws(() => verifyPw2CandidateInventory(bad), /stock PW2/)
  }
})

test('only two matching mandatory early-login capabilities are added to the core', () => {
  const p = candidate()
  const baseline = buildPolicy()
  const required = inventory().channels.filter(c => !c.required)
  const covered = policy => required.filter(c => capabilityVersion(policy, c.name) === c.version)
  assert.equal(covered(baseline).length, 1)
  assert.deepEqual(covered(p).map(c => c.name).sort(), ['forge:tier_sorting', 'tacz:handshake', 'tacztweaks:handshake'])
  assert.deepEqual(p.mods, [])
  for (const key of ['channels', 'registries', 'datapackRegistries', 'configurationFiles', 'postLogin']) {
    assert.equal(p[key].size, 0)
  }
  assert.notEqual(p.loginOnly.get('tacz:handshake'), candidate().loginOnly.get('tacz:handshake'))
  const status = response(inventory())
  assert.throws(() => checkStatus(status, p, {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED', message: /90 required channels/ })
  assert.throws(() => checkStatus(status, baseline, {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED', message: /92 required channels/ })
})

test('ordinary session rejects PW2 stock before opening login or requesting auth', async () => {
  const { profile, handlers } = createPw2CandidateProfile()
  let pings = 0
  await assert.rejects(runSession({
    host: '127.0.0.1', port: 25565, username: 'Pw2Candidate', profile,
    onDeviceCode () { assert.fail('unexpected authentication request') }
  }, { handlers, protocol: {
    async ping () { pings++; return response(inventory()) },
    createClient () { assert.fail('unexpected login connection') }
  } }), { stage: 'preflight', code: 'REQUIRED_CHANNEL_UNSUPPORTED', message: /90 required channels/ })
  assert.equal(pings, 1)
})
