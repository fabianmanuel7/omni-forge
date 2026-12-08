'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { proto } = require('prismarine-nbt')
const { buildPolicy, capabilityVersion } = require('./policy')
const { runSession, normalize } = require('./session')
const { createPw2CandidateProfile } = require('./pw2-candidate-profile')
const { integer, list, str, mapPairs } = require('./codecs')
const { createPw2DetachedReplayLab } = require('./pw2-detached-replay-test-fixture')
const { PW2_DATAPACK_BATCH } = require('./addons/pw2-datapack-batch')
const { syntheticCodec } = require('./addons/pw2-datapack-test-fixture')
const { datapackRegistries } = require('../evidence/fixtures/pw2-stock-login-requirements.json')
const { inventory } = require('../evidence/prehistoric-world-2-9.3.0.json')
const mezz = 'mezz_config:server_config'
const yungs = 'yungscavebiomes:messages'
const versions = [[mezz, '2'], [yungs, '1.0']]
const shatter = Buffer.from('00c04ca00000000000402d0000000000004058480000000000', 'hex')
const candidate = createPw2CandidateProfile({ liveMezzConfig: true, liveYungsCave: true })
function build () { return buildPolicy(candidate.profile, candidate.handlers) }

test('stock candidate adds just the two exact receiver capabilities with isolated fresh handlers', async () => {
  for (const name of [mezz, yungs]) {
    assert.equal(createPw2CandidateProfile().profile.channels?.[name], undefined)
    assert.notEqual(build().channels.get(name), build().channels.get(name))
    const wrong = { ...candidate.handlers, channels: { ...candidate.handlers.channels, [name]: { version: candidate.profile.channels[name], play () {} } } }
    assert.throws(() => buildPolicy(candidate.profile, wrong), { code: 'HANDLER_MISSING' })
  }
  const missing = policy => inventory.channels.filter(([n, v, optional]) => !optional && capabilityVersion(policy, n) !== v).length
  assert.equal(missing(build()), missing(buildPolicy(createPw2CandidateProfile().profile, createPw2CandidateProfile().handlers)) - 2)
  assert.throws(() => normalize({ pw2LiveFluidCatalogs: true }), { code: 'INVALID_PW2_FLUID_CATALOG_MODE' })
  assert.throws(() => normalize({ pw2LiveTailCatalogs: true }), { code: 'INVALID_PW2_TAIL_CATALOG_MODE' })
  await assert.rejects(runSession({ username: 'PW2Test', localTest: true, profile: candidate.profile }, {
    handlers: candidate.handlers, protocol: { ping () { assert.fail('Receiver escaped exact lab gate') } }
  }), { code: 'INVALID_PW2_RECEIVER_MODE' })
})

function lab (overrides = {}, properties = {}) {
  // Isolate the new receivers from the existing TaCZ early handlers.
  const { loginOnly, ...profile } = candidate.profile
  const policy = buildPolicy(profile, { channels: candidate.handlers.channels })
  const events = []
  const f = createPw2DetachedReplayLab().lab({ policy, localDatapackBatch: PW2_DATAPACK_BATCH,
    report (event, fields) { events.push({ event, fields }) }, ...overrides },
  { state: 'play', omniLoopbackDiagnostic: true, setSocket () {}, ...properties })
  f.negotiate = (rows = versions) => f.emit(1, Buffer.concat([integer(1), list([], str), mapPairs(rows),
    list([], str), list(datapackRegistries, str)]))
  f.makePlay = () => f.session.validatePlayStart({ dimensionCodec: proto.createPacketBuffer('nbt', { ...syntheticCodec(), name: '' }) })
  f.receive = () => f.client.emit('custom_payload', { channel: yungs, data: shatter })
  return { ...f, events }
}

test('receiver cannot shadow login/raw roles or activate ahead of valid ModList and PLAY', () => {
  assert.throws(() => lab({}, { omniLoopbackDiagnostic: false }), /exclusive stock loopback PW2 startup/)
  assert.throws(() => lab({ localPlayObservers: new Map([[mezz, () => {}]]) }), /exclusive stock loopback PW2 startup/)
  const missing = lab(); missing.negotiate([[yungs, '1.0']])
  assert.equal(missing.failures[0].code, 'NEGOTIATION_INVENTORY_CHANGED')
  assert.equal(missing.sent.length, 0)
  const early = lab(); early.negotiate(); early.receive()
  assert.equal(early.failures[0].code, 'INVALID_PW2_RECEIVER_PHASE')
  assert.equal(early.sent.length, 1)
  assert.ok(!early.events.some(e => e.event === 'yungs_cave_icicle_shatter'))
})

test('validated PLAY receives the original shatter vector without exposing location or writing', () => {
  const f = lab(); f.negotiate(); f.makePlay(); f.receive()
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 1)
  assert.deepEqual(f.events.find(e => e.event === 'yungs_cave_icicle_shatter'), {
    event: 'yungs_cave_icicle_shatter', fields: { channel: yungs }
  })
})

const native = process.env.OMNI_PW2_MEZZ_CHUNKS_NATIVE_DIR
test('validated dispatcher consumes the two original Mezz packet IDs without writing', { skip: !native }, () => {
  const { readFileSync } = require('node:fs')
  const { join } = require('node:path')
  const f = lab(); f.negotiate(); f.makePlay()
  for (const file of ['mezz-id-order.bin', 'mezz-chunks-native-a.bin']) {
    f.client.emit('custom_payload', { channel: mezz, data: readFileSync(join(native, file)) })
  }
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 1)
  assert.deepEqual(f.events.find(e => e.event === 'pw2_mezz_config_applied'), {
    event: 'pw2_mezz_config_applied', fields: { entries: 3 }
  })
})

test('negotiated Particular handles the sole native empty packet and never writes a reply', () => {
  const only = createPw2CandidateProfile({ liveParticular: true })
  const { loginOnly, ...profile } = only.profile
  const f = lab({ policy: buildPolicy(profile, { channels: only.handlers.channels }) })
  const name = 'particular:main'
  f.negotiate([[name, '1']])
  f.makePlay()
  f.client.emit('custom_payload', { channel: name, data: Buffer.of(0) })
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 1)
  f.client.emit('custom_payload', { channel: name, data: Buffer.of(0, 0) })
  assert.equal(f.failures[0].code, 'FML_MESSAGE_REJECTED')
  assert.equal(f.sent.length, 1)
})

test('Patchouli and Kambrik receive only in exclusive negotiated validated PLAY', async () => {
  const names = ['patchouli:main', 'kambrik:test_msg']
  const pair = createPw2CandidateProfile({ livePatchouli: true, liveKambrikTest: true })
  const { loginOnly, ...profile } = pair.profile
  assert.deepEqual(Object.entries(profile.channels), names.map(name => [name, '1']))
  for (const name of names) {
    const wrong = { channels: { ...pair.handlers.channels, [name]: { version: '1', play () {} } } }
    assert.throws(() => buildPolicy(profile, wrong), { code: 'HANDLER_MISSING' })
  }
  const policy = () => buildPolicy(profile, { channels: pair.handlers.channels })
  for (const name of names) assert.notEqual(policy().channels.get(name), policy().channels.get(name))
  const frames = [Buffer.of(1), Buffer.concat([integer(1), str('{"msg":"private fixture"}')])]
  const rows = names.map(name => [name, '1'])
  const noWorld = lab({ policy: policy() }); noWorld.negotiate(rows)
  noWorld.client.emit('custom_payload', { channel: names[0], data: frames[0] })
  assert.equal(noWorld.failures[0].code, 'INVALID_PW2_RECEIVER_PHASE')
  const f = lab({ policy: policy() }); f.negotiate(rows); f.makePlay()
  frames.forEach((data, i) => f.client.emit('custom_payload', { channel: names[i], data }))
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 1)
  assert.doesNotMatch(JSON.stringify(f.events), /private fixture/)
  assert.throws(() => lab({ policy: policy(), localPlayObservers: new Map([[names[1], () => {}]]) }),
    /exclusive stock loopback PW2 startup/)
  await assert.rejects(runSession({ username: 'PW2Test', localTest: true, profile: pair.profile }, {
    handlers: pair.handlers, protocol: { ping () { assert.fail('Receiver escaped exact lab gate') } }
  }), { code: 'INVALID_PW2_RECEIVER_MODE' })
})

test('Enderman flash and Bountiful clipboard are passive, opt-in, scoped to independent validated PLAY sessions', async () => {
  const pair = createPw2CandidateProfile({ liveEndermanFlash: true, liveBountifulClipboard: true })
  const { loginOnly, ...profile } = pair.profile
  const names = ['endermanoverhaul:main', 'bountiful:clipboard_copy']
  assert.deepEqual(Object.entries(profile.channels), names.map(name => [name, '1']))
  for (const name of names) {
    assert.equal(createPw2CandidateProfile().profile.channels?.[name], undefined)
    const wrong = { channels: { ...pair.handlers.channels, [name]: { version: '1', play () {} } } }
    assert.throws(() => buildPolicy(profile, wrong), { code: 'HANDLER_MISSING' })
  }
  const build = () => buildPolicy(profile, { channels: pair.handlers.channels })
  const rows = names.map(name => [name, '1'])
  const frames = [Buffer.of(1), Buffer.concat([integer(1), str('{"text":"private fixture"}')])]
  const before = lab({ policy: build() }); before.negotiate(rows)
  before.client.emit('custom_payload', { channel: names[1], data: frames[1] })
  assert.equal(before.failures[0].code, 'INVALID_PW2_RECEIVER_PHASE')
  const policy = build()
  const f = lab({ policy }); f.negotiate(rows); f.makePlay()
  frames.forEach((data, i) => f.client.emit('custom_payload', { channel: names[i], data }))
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 1)
  assert.doesNotMatch(JSON.stringify(f.events), /private fixture/)
  const clip = policy.channels.get(names[1])
  assert.equal(clip.matchesClipboard('private fixture'), true)
  assert.equal(build().channels.get(names[1]).matchesClipboard('private fixture'), false)
  clip.disconnect()
  assert.equal(clip.matchesClipboard('private fixture'), false)
  await assert.rejects(runSession({ username: 'PW2Test', localTest: true, profile: pair.profile }, {
    handlers: pair.handlers, protocol: { ping () { assert.fail('Receiver escaped exact lab gate') } }
  }), { code: 'INVALID_PW2_RECEIVER_MODE' })
})

test('Aquamirae sound is available only in negotiated exact-stock PLAY without a reply or action', async () => {
  const candidate = createPw2CandidateProfile({ liveAquamiraeScroll: true })
  const name = 'aquamirae:main'
  const { loginOnly, ...profile } = candidate.profile
  assert.deepEqual(profile.channels, { [name]: '1' })
  assert.equal(createPw2CandidateProfile().profile.channels?.[name], undefined)
  assert.throws(() => buildPolicy(profile, { channels: { [name]: { version: '1', play () {} } } }),
    { code: 'HANDLER_MISSING' })
  const build = () => buildPolicy(profile, { channels: candidate.handlers.channels })
  assert.notEqual(build().channels.get(name), build().channels.get(name))
  const frame = Buffer.from('0000000007', 'hex')
  const early = lab({ policy: build() }); early.negotiate([[name, '1']])
  early.client.emit('custom_payload', { channel: name, data: frame })
  assert.equal(early.failures[0].code, 'INVALID_PW2_RECEIVER_PHASE')
  const f = lab({ policy: build() }); f.negotiate([[name, '1']]); f.makePlay()
  f.client.emit('custom_payload', { channel: name, data: frame })
  assert.deepEqual(f.failures, [])
  assert.deepEqual(f.events.find(e => e.event === 'pw2_aquamirae_scroll_sound'), {
    event: 'pw2_aquamirae_scroll_sound', fields: { soundId: 'aquamirae:effect.mystery' }
  })
  assert.equal(f.sent.length, 1)
  f.client.emit('custom_payload', { channel: name, data: Buffer.from('0000000008', 'hex') })
  assert.equal(f.failures[0].code, 'FML_MESSAGE_REJECTED')
  assert.equal(f.sent.length, 1)
  await assert.rejects(runSession({ username: 'PW2Test', localTest: true, profile: candidate.profile }, {
    handlers: candidate.handlers, protocol: { ping () { assert.fail('Receiver escaped exact lab gate') } }
  }), { code: 'INVALID_PW2_RECEIVER_MODE' })
})

test('Bountiful completion alert negotiates separately, reads only in validated PLAY and does not reply', async () => {
  const name = 'bountiful:play_sound_on_client'
  const candidate = createPw2CandidateProfile({ liveBountifulAlert: true })
  const { loginOnly, ...profile } = candidate.profile
  assert.deepEqual(profile.channels, { [name]: '1' })
  assert.equal(createPw2CandidateProfile().profile.channels?.[name], undefined)
  assert.throws(() => buildPolicy(profile, { channels: { [name]: { version: '1', play () {} } } }),
    { code: 'HANDLER_MISSING' })
  const build = () => buildPolicy(profile, { channels: candidate.handlers.channels })
  const wire = Buffer.concat([Buffer.of(1), str('{"soundEvent":"minecraft:entity.experience_orb.pickup","volume":1.0,"pitch":1.0}')])
  const early = lab({ policy: build() }); early.negotiate([[name, '1']])
  early.client.emit('custom_payload', { channel: name, data: wire })
  assert.equal(early.failures[0].code, 'INVALID_PW2_RECEIVER_PHASE')
  const f = lab({ policy: build() }); f.negotiate([[name, '1']]); f.makePlay()
  f.client.emit('custom_payload', { channel: name, data: wire })
  assert.deepEqual(f.failures, [])
  assert.deepEqual(f.events.find(r => r.event === 'pw2_bountiful_completion_alert_requested'), {
    event: 'pw2_bountiful_completion_alert_requested',
    fields: { sound: 'minecraft:entity.experience_orb.pickup', volume: 1, pitch: 1, toast: 'PERIODIC_NOTIFICATION' }
  })
  assert.equal(f.sent.length, 1)
  await assert.rejects(runSession({ username: 'PW2Test', localTest: true, profile: candidate.profile }, {
    handlers: candidate.handlers, protocol: { ping () { assert.fail('Receiver escaped exact lab gate') } }
  }), { code: 'INVALID_PW2_RECEIVER_MODE' })
})

test('SimpleBedrockModel offers only the exact native version, after validated PLAY with no reply', async () => {
  const name = 'simplebedrockmodel:network'
  const candidate = createPw2CandidateProfile({ liveSimpleBedrock: true })
  const { loginOnly, ...profile } = candidate.profile
  assert.deepEqual(profile.channels, { [name]: '0.1.0' })
  assert.equal(createPw2CandidateProfile().profile.channels?.[name], undefined)
  assert.throws(() => buildPolicy(profile, { channels: { [name]: { version: '0.1.0', play () {} } } }),
    { code: 'HANDLER_MISSING' })
  const build = () => buildPolicy(profile, { channels: candidate.handlers.channels })
  const frame = Buffer.of(0x64)
  const early = lab({ policy: build() }); early.negotiate([[name, '0.1.0']])
  early.client.emit('custom_payload', { channel: name, data: frame })
  assert.equal(early.failures[0].code, 'INVALID_PW2_RECEIVER_PHASE')
  const policy = build()
  const f = lab({ policy }); f.negotiate([[name, '0.1.0']]); f.makePlay()
  f.client.emit('custom_payload', { channel: name, data: frame })
  assert.deepEqual(f.failures, [])
  assert.deepEqual(f.events.find(r => r.event === 'pw2_simplebedrock_hand_swap_visual_requested'), {
    event: 'pw2_simplebedrock_hand_swap_visual_requested', fields: { packetId: 100, pending: true }
  })
  assert.equal(policy.channels.get(name).pending(), true)
  assert.equal(build().channels.get(name).pending(), false)
  assert.equal(f.sent.length, 1)
  f.client.emit('custom_payload', { channel: name, data: Buffer.of(0x64, 0) })
  assert.equal(f.failures[0].code, 'FML_MESSAGE_REJECTED')
  assert.equal(f.sent.length, 1)
  await assert.rejects(runSession({ username: 'PW2Test', localTest: true, profile: candidate.profile }, {
    handlers: candidate.handlers, protocol: { ping () { assert.fail('Receiver escaped exact lab gate') } }
  }), { code: 'INVALID_PW2_RECEIVER_MODE' })
})

test('CreateAddition is exact-version headless receive only and never sends a goggle query', async () => {
  const name = 'createaddition:main'
  const saved = createPw2CandidateProfile({ liveCreateAddition: true })
  const { loginOnly, ...profile } = saved.profile
  assert.deepEqual(profile.channels, { [name]: '1' })
  assert.equal(createPw2CandidateProfile().profile.channels?.[name], undefined)
  assert.throws(() => createPw2CandidateProfile({ liveCreateAddition: 'true' }), /boolean/)
  assert.throws(() => buildPolicy(profile, { channels: { [name]: { version: '1', play () {} } } }),
    { code: 'HANDLER_MISSING' })
  const build = () => buildPolicy(profile, { channels: saved.handlers.channels })
  // Paired stock Java golden tests independently check both explicit
  // discriminator roles and every signed overflow case.
  const clientbound = Buffer.from('010000000000000000800000007fffffff', 'hex')
  const c2sOnly = Buffer.from('00000000000000000000000000', 'hex')
  const early = lab({ policy: build() }); early.negotiate([[name, '1']])
  early.client.emit('custom_payload', { channel: name, data: clientbound })
  assert.equal(early.failures[0].code, 'INVALID_PW2_RECEIVER_PHASE')

  const policy = build()
  const f = lab({ policy }); f.negotiate([[name, '1']]); f.makePlay()
  f.client.emit('custom_payload', { channel: name, data: clientbound })
  assert.deepEqual(f.failures, [])
  assert.ok(f.events.some(r => r.event === 'pw2_createaddition_energy_cache_applied'))
  assert.notDeepEqual(policy.channels.get(name).current(), build().channels.get(name).current())
  const savedState = policy.channels.get(name).current()
  f.client.emit('custom_payload', { channel: name, data: c2sOnly })
  assert.equal(f.failures[0].code, 'FML_MESSAGE_REJECTED')
  assert.deepEqual(policy.channels.get(name).current(), savedState)
  assert.equal(f.sent.length, 1) // the Forge ModList response, nothing in PLAY.
  await assert.rejects(runSession({ username: 'PW2Test', localTest: true, profile: saved.profile }, {
    handlers: saved.handlers, protocol: { ping () { assert.fail('Receiver escaped exact lab gate') } }
  }), { code: 'INVALID_PW2_RECEIVER_MODE' })
})

test('Bountiful board selection is a stock-loopback no-input capability only', async () => {
  const name = 'bountiful:select_bounty'
  const saved = createPw2CandidateProfile({ liveBountifulBoardSelect: true })
  const { loginOnly, ...profile } = saved.profile
  assert.deepEqual(profile.channels, { [name]: '1' })
  assert.equal(createPw2CandidateProfile().profile.channels?.[name], undefined)
  assert.throws(() => createPw2CandidateProfile({ liveBountifulBoardSelect: 'true' }), /boolean/)
  assert.throws(() => buildPolicy(profile, { channels: { [name]: { version: '1', play () {} } } }),
    { code: 'HANDLER_MISSING' })
  const build = () => buildPolicy(profile, { channels: saved.handlers.channels })
  assert.throws(() => lab({ policy: build() }, { omniLoopbackDiagnostic: false }), /exclusive stock loopback/)
  assert.throws(() => lab({ policy: build(), localPlayObservers: new Map([[name, () => {}]]) }), /exclusive stock loopback/)
  const missing = lab({ policy: build() }); missing.negotiate([])
  assert.equal(missing.failures[0].code, 'NEGOTIATION_INVENTORY_CHANGED')
  assert.equal(missing.sent.length, 0)
  const early = lab({ policy: build() }); early.negotiate([[name, '1']])
  early.client.emit('custom_payload', { channel: name, data: Buffer.of(0) })
  assert.equal(early.failures[0].code, 'INVALID_PW2_RECEIVER_PHASE')
  assert.equal(early.sent.length, 1)
  const f = lab({ policy: build() }); f.negotiate([[name, '1']]); f.makePlay()
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 1)
  f.client.emit('custom_payload', { channel: name, data: Buffer.of(0) })
  assert.equal(f.failures[0].code, 'FML_MESSAGE_REJECTED')
  assert.equal(f.sent.length, 1)
  await assert.rejects(runSession({ username: 'PW2Test', localTest: true, profile: saved.profile }, {
    handlers: saved.handlers, protocol: { ping () { assert.fail('Board selection escaped exact lab gate') } }
  }), { code: 'INVALID_PW2_RECEIVER_MODE' })
})
