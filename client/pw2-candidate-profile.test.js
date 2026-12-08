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

test('selected stock offline candidate can implement exactly one additional PLAY channel', () => {
  const channel = 'sereneseasons:main'
  const { profile, handlers } = createPw2CandidateProfile({ liveSereneSeasons: true })
  assert.equal(candidate().channels.has(channel), false)
  const p = buildPolicy(profile, handlers)
  const q = buildPolicy(profile, handlers)
  assert.deepEqual([...p.channels.keys()], [channel])
  assert.deepEqual(p.mods, [])
  assert.equal(capabilityVersion(p, channel), '1')
  assert.notEqual(p.channels.get(channel), q.channels.get(channel))
  assert.throws(() => checkStatus(response(inventory()), p, {}), {
    code: 'REQUIRED_CHANNEL_UNSUPPORTED', message: /89 required channels/
  })
  assert.throws(() => buildPolicy(profile, { ...handlers, channels: {
    [channel]: { version: '1', play: () => {} }
  } }), { code: 'HANDLER_MISSING' })
  assert.throws(() => buildPolicy({ ...profile, identity: 'unrelated-profile' }, handlers), { code: 'HANDLER_MISSING' })
  assert.throws(() => buildPolicy({ ...profile, channels: { [channel]: '2' } }, handlers), { code: 'HANDLER_MISSING' })
  assert.throws(() => createPw2CandidateProfile({ liveSereneSeasons: 'yes' }), /boolean/)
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

test('GlitchCore opt-in creates fresh stock config handlers, never installs the metadata observer, and combines with Seasons', () => {
  const channel = 'glitchcore:config_sync'
  const { glitchCoreObserver } = require('./addons/pw2-glitchcore')
  const { profile, handlers } = createPw2CandidateProfile({ liveGlitchCore: true })
  assert.equal(candidate().channels.has(channel), false)
  const p = buildPolicy(profile, handlers)
  const q = buildPolicy(profile, handlers)
  assert.deepEqual([...p.channels.keys()], [channel])
  assert.deepEqual(p.mods, [])
  assert.equal(capabilityVersion(p, channel), '1')
  assert.notEqual(p.channels.get(channel), q.channels.get(channel))
  assert.equal(p.channels.get(channel).getConfig('seasons'), null)
  assert.equal(typeof p.channels.get(channel).reset, 'function')
  assert.throws(() => buildPolicy(profile, { ...handlers, channels: { [channel]: glitchCoreObserver } }),
    { code: 'HANDLER_MISSING' })
  assert.throws(() => buildPolicy({ ...profile, channels: { [channel]: '2' } }, handlers), { code: 'HANDLER_MISSING' })
  assert.throws(() => buildPolicy({ ...profile, identity: 'unrelated-profile' }, handlers), { code: 'HANDLER_MISSING' })
  assert.throws(() => createPw2CandidateProfile({ liveGlitchCore: 1 }), /boolean/)
  const combined = createPw2CandidateProfile({ liveSereneSeasons: true, liveGlitchCore: true })
  const both = buildPolicy(combined.profile, combined.handlers)
  assert.deepEqual([...both.channels.keys()].sort(), [channel, 'sereneseasons:main'])
  assert.throws(() => checkStatus(response(inventory()), both, {}), {
    code: 'REQUIRED_CHANNEL_UNSUPPORTED', message: /88 required channels/
  })
})

test('the season-aware candidate is denied before network use outside the stock diagnostic', async () => {
  const { profile, handlers } = createPw2CandidateProfile({ liveSereneSeasons: true })
  await assert.rejects(runSession({
    host: 'example.org', port: 25565, username: 'Pw2Candidate', profile
  }, { handlers, protocol: {
    async ping () { assert.fail('unexpected ping') },
    createClient () { assert.fail('unexpected login connection') }
  } }), { stage: 'config', code: 'INVALID_PW2_SERENE_MODE' })
})

test('the GlitchCore candidate is denied before network use outside the stock diagnostic', async () => {
  const { profile, handlers } = createPw2CandidateProfile({ liveGlitchCore: true })
  await assert.rejects(runSession({
    host: 'example.org', port: 25565, username: 'Pw2Candidate', profile
  }, { handlers, protocol: {
    async ping () { assert.fail('unexpected ping') },
    createClient () { assert.fail('unexpected login connection') }
  } }), { stage: 'config', code: 'INVALID_PW2_GLITCHCORE_MODE' })
})

test('Wither stock opt-in requires its exact fresh receiver and accounts for precisely one channel', () => {
  const { CHANNEL, witherSyncObserver } = require('./addons/pw2-wither')
  const flags = { liveSereneSeasons: true, liveGlitchCore: true, liveWitherSpawnAnimation: true }
  const { profile, handlers } = createPw2CandidateProfile(flags)
  const one = buildPolicy(profile, handlers)
  assert.equal(candidate().channels.has(CHANNEL), false)
  assert.deepEqual([...one.channels.keys()].sort(), ['glitchcore:config_sync', 'sereneseasons:main', CHANNEL])
  assert.deepEqual(one.mods, [])
  assert.equal(capabilityVersion(one, CHANNEL), '1')
  assert.notEqual(one.channels.get(CHANNEL), buildPolicy(profile, handlers).channels.get(CHANNEL))
  assert.throws(() => checkStatus(response(inventory()), one, {}), {
    code: 'REQUIRED_CHANNEL_UNSUPPORTED', message: /87 required channels/
  })
  for (const wrong of [witherSyncObserver, one.channels.get(CHANNEL), () => one.channels.get(CHANNEL)]) {
    assert.throws(() => buildPolicy(profile, { ...handlers, channels: { ...handlers.channels, [CHANNEL]: wrong } }), {
      code: 'HANDLER_MISSING'
    })
  }
  assert.throws(() => buildPolicy({ ...profile, channels: { ...profile.channels, [CHANNEL]: '2' } }, handlers),
    { code: 'HANDLER_MISSING' })
  assert.throws(() => createPw2CandidateProfile({ liveWitherSpawnAnimation: '1' }), /boolean/)
})

test('the live Wither receiver requires the local stock diagnostic before network use', async () => {
  const { profile, handlers } = createPw2CandidateProfile({ liveWitherSpawnAnimation: true })
  await assert.rejects(runSession({
    host: 'example.invalid', port: 25565, username: 'Pw2Candidate', profile
  }, { handlers, protocol: {
    async ping () { assert.fail('unexpected ping') },
    createClient () { assert.fail('unexpected login connection') }
  } }), { stage: 'config', code: 'INVALID_PW2_WITHER_MODE' })
})

test('ConfigLib opt-in accounts for one exact mandatory channel only with the fresh canonical factory', () => {
  const { CHANNEL, VERSION, makePw2ConfigLibObserver } = require('./addons/pw2-supermartijn')
  const flags = { liveSereneSeasons: true, liveGlitchCore: true, liveWitherSpawnAnimation: true, liveConfigLib: true }
  const { profile, handlers } = createPw2CandidateProfile(flags)
  const p = buildPolicy(profile, handlers)
  assert.equal(candidate().channels.has(CHANNEL), false)
  assert.equal(capabilityVersion(p, CHANNEL), VERSION)
  assert.notEqual(p.channels.get(CHANNEL), buildPolicy(profile, handlers).channels.get(CHANNEL))
  assert.throws(() => checkStatus(response(inventory()), p, {}), {
    code: 'REQUIRED_CHANNEL_UNSUPPORTED', message: /86 required channels/
  })
  for (const wrong of [makePw2ConfigLibObserver, makePw2ConfigLibObserver(), p.channels.get(CHANNEL)]) {
    assert.throws(() => buildPolicy(profile, { ...handlers, channels: { ...handlers.channels, [CHANNEL]: wrong } }),
      { code: 'HANDLER_MISSING' })
  }
  assert.throws(() => buildPolicy({ ...profile, channels: { ...profile.channels, [CHANNEL]: 'another' } }, handlers),
    { code: 'HANDLER_MISSING' })
  assert.throws(() => createPw2CandidateProfile({ liveConfigLib: 'true' }), /boolean/)
})

test('ConfigLib PW2 option is not available before a trusted local stock diagnostic', async () => {
  const { profile, handlers } = createPw2CandidateProfile({ liveConfigLib: true })
  await assert.rejects(runSession({
    host: 'example.invalid', port: 25565, username: 'Pw2Candidate', profile
  }, { handlers, protocol: {
    async ping () { assert.fail('unexpected ping') },
    createClient () { assert.fail('unexpected login connection') }
  } }), { stage: 'config', code: 'INVALID_PW2_CONFIGLIB_MODE' })
})
