'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { Reader, integer, str } = require('./codecs')
const { CORE, buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab } = require('./pw2-detached-replay-test-fixture')
const q = require('./pw2-stock-forge-config-queue')
const fw = require('./addons/pw2-framework')
const bag = require('./addons/pw2-backpacked')
const { createPw2TaCzEntityMappingSession } = require('./addons/pw2-tacz-entity-sync')
const { createPw2TaczTweaksEarlyLogin } = require('./addons/pw2-tacz-tweaks')
const stockEarly = require('../evidence/fixtures/pw2-stock-early-login.json')

const dir = process.env.OMNI_PW2_FULL_FORGE_QUEUE_DIR
const HANDSHAKE = 'fml:handshake'
const TACZ = 'tacz:handshake'
const TWEAKS = 'tacztweaks:handshake'
const loginOnly = { [TACZ]: '1.0.14', [TWEAKS]: '2.15' }

function fixture () {
  const lab = createPw2DetachedReplayLab(dir)
  const { capture } = lab
  const configs = capture('forge-config-queue-data.bin', q.PW2_CONFIG_QUEUE_MAX_BODIES)
  const config = q.verifyPw2StockForgeConfigQueue(capture('forge-config-queue.tsv', q.PW2_CONFIG_QUEUE_MAX_AUTHORITY),
    capture('forge-config-queue-summary.tsv', q.PW2_CONFIG_QUEUE_MAX_SUMMARY), configs)
  assert.equal(config.frames, 36)
  assert.equal(config.applied, false)
  const registries = lab.frames()
  const postFrames = [...Array.from({ length: 4 }, (_, i) => capture('framework-' + i + '.bin', fw.MAX_FRAME_BYTES)),
    capture('backpacked.bin', bag.CATALOG_BYTES)]
  const ackHex = capture('ack.txt', 6).toString('ascii')
  assert.match(ackHex, /^[0-9a-f]{2}\n[0-9a-f]{2}\n$/)
  const [fwAck, bagAck] = ackHex.trim().split('\n').map(body => Buffer.from(body, 'hex'))
  const queue = [
    { channel: TACZ, body: capture('early-tacz.bin', 400), ack: Buffer.from(stockEarly.ackHex, 'hex') },
    { channel: TWEAKS, body: capture('early-tacz-tweaks.bin', 443), ack: null },
    { channel: HANDSHAKE, body: capture('early-fml-display.bin', 65536), ack: null },
    { channel: HANDSHAKE, body: capture('early-fml-modlist.bin', 65536) },
    ...registries.map(({ body }) => ({ channel: HANDSHAKE, body, ack: integer(99) }))
  ]
  let offset = 0
  for (const { queueIndex, bodyBytes } of config.receipts) {
    assert.equal(queue.length, queueIndex)
    queue.push({ channel: HANDSHAKE, body: configs.subarray(offset, offset + bodyBytes), ack: integer(99) })
    offset += bodyBytes
  }
  assert.equal(offset, configs.length)
  assert.equal(queue.length, 68)
  queue.push(...postFrames.map((body, i) => ({ channel: i < 4 ? fw.CHANNEL : bag.CHANNEL, body, ack: i < 4 ? fwAck : bagAck })))
  assert.equal(queue.length, 73)
  const evidence = { ...lab.readEvidence(registries), ...lab.readCatalogEvidence(2), ...lab.readPtbpEvidence(),
    ...lab.readBlockSerializerEvidence(), ...lab.readFinalRegistryEvidence() }

  function make ({ fwFactory = fw.createPw2FrameworkReplayConfigSession, witness = { config, postFrames } } = {}) {
    const framework = fwFactory()
    const backpacked = bag.createPw2BackpackedCatalogSession()
    const versions = { [fw.CHANNEL]: fw.VERSION, [bag.CHANNEL]: bag.VERSION }
    let loaderCalled = false
    const trackedConfig = config.receipts.find(row => row.name !== 'forge-server.toml').name
    const policy = buildPolicy({ loginOnly, postLogin: versions, configurationFiles: { [trackedConfig]: 'test' } }, {
      loginOnly: { [TACZ]: createPw2TaCzEntityMappingSession, [TWEAKS]: createPw2TaczTweaksEarlyLogin },
      postLogin: { [fw.CHANNEL]: framework.handler, [bag.CHANNEL]: backpacked.handler },
      configurationFiles: { [trackedConfig]: { version: 'test', load () { loaderCalled = true } } }
    })
    const reported = []
    const options = { ...evidence, policy, localStockForgeQueueReplay: witness,
      report (name, data) { if (name === 'forge_configuration') reported.push(data.name) } }
    const f = lab.orderedLab(options, false)
    return { ...f, policy, framework, backpacked, loaderCalled: () => loaderCalled, reported, options }
  }

  function inject (f, position, candidate = queue[position]) {
    f.emit(position, candidate.body, candidate.channel)
  }
  function through (f, end) {
    for (let i = 0; i < end; ++i) inject(f, i)
    assert.deepEqual(f.failures, [])
  }
  return { lab, config, postFrames, queue, make, inject, through }
}

function expectModList (reply, original) {
  const allowed = { ...CORE, ...loginOnly }
  const r = new Reader(original)
  assert.equal(r.byte(), 1)
  r.list(p => p.string(), 1024)
  const remote = new Map(r.list(p => [p.resource(), p.string(256)]))
  const expected = [...remote].filter(([name, version]) => Object.hasOwn(allowed, name) && allowed[name] === version)
  assert.equal(expected.length, 6) // four core channels and two audited early roles
  const a = new Reader(reply)
  assert.equal(a.byte(), 2)
  assert.deepEqual(a.list(p => p.string()), [])
  assert.deepEqual(a.list(p => [p.resource(), p.string()]), expected)
  assert.equal(a.count(), 0)
  a.finish()
}

test('replays all 73 original Forge positions with 71 local responses and no PLAY', { skip: !dir }, t => {
  const { queue, config, make, through } = fixture()
  const f = make()
  through(f, queue.length)
  assert.equal(f.sent.length, 71)
  assert.deepEqual(f.reported, config.receipts.map(row => row.name))
  assert.equal(f.loaderCalled(), false)
  assert.equal(f.framework.complete(), true)
  assert.equal(f.backpacked.getCatalog().size, 15)
  let n = 0
  for (const [slot, { channel, ack, body }] of queue.entries()) {
    if (ack === null) continue // Original placements 1 (Tweaks), 2 (Forge display).
    const reply = f.sent[n++]
    assert.equal(reply.id, slot)
    assert.equal(reply.channel, channel)
    if (slot === 3) expectModList(reply.body, body)
    else assert.deepEqual(reply.body, ack)
  }
  assert.ok(f.sent.find(reply => reply.id === 25)?.blockCatalog)
  assert.ok(f.sent.find(reply => reply.id === 31)?.entityTypes)
  assert.throws(() => f.session.validatePlayStart({ get dimensionCodec () { assert.fail('PLAY state must not be accessed') } }),
    { code: 'UNSUPPORTED_PLAY_CHANNEL' })
  f.client.emit('custom_payload', { channel: bag.CHANNEL, data: str('detached') })
  assert.equal(f.sent.length, 71)
  assert.equal(f.failures.length, 1)
  assert.equal(f.failures[0].code, 'UNSUPPORTED_PLAY_CHANNEL')
  t.diagnostic('73 original Forge positions; 71 local responses; no reply for 1 or 2; original post ACKs; PLAY denied')
})

test('detached Forge queue refuses skipped, changed, swapped, or repeated slots without a reply', { skip: !dir }, () => {
  const { queue, make, through, inject } = fixture()
  for (const [end, slot, altered, code] of [
    [2, 3, queue[3], 'INVALID_FML_SEQUENCE'],
    [32, 32, { ...queue[32], body: Buffer.concat([queue[32].body, Buffer.of(0)]) }, 'FML_MESSAGE_REJECTED'],
    [32, 32, queue[33], 'UNSUPPORTED_FORGE_CONFIGURATION'],
    [33, 32, queue[32], 'INVALID_FML_SEQUENCE'],
    [67, 67, queue[68], 'INVALID_FML_SEQUENCE'],
    [68, 68, queue[69], 'INVALID_FML_SEQUENCE'],
    [71, 71, queue[72], 'INVALID_FML_SEQUENCE']
  ]) {
    const f = make()
    through(f, end)
    const before = f.sent.length
    inject(f, slot, altered)
    assert.equal(f.sent.length, before, 'refuse position ' + slot)
    assert.equal(f.failures.length, 1)
    assert.equal(f.failures[0].code, code)
    assert.equal(f.backpacked.getCatalog(), undefined)
  }
})

test('full queue refuses unbranded replay, duplicate post evidence, and a late real socket', { skip: !dir }, () => {
  const { lab, config, postFrames, make, through, inject } = fixture()
  assert.throws(() => make({ witness: { config: { ...config }, postFrames } }), /exclusive original PW2/)
  assert.throws(() => make({ witness: { config, postFrames: [postFrames[0], ...postFrames.slice(0, 1), ...postFrames.slice(2)] } }),
    /distinct original/)
  assert.throws(() => make({ fwFactory: () => fw.createPw2FrameworkConfigSession(() => assert.fail('must not call arbitrary sink')) }),
    /exclusive original PW2/)
  const f = make()
  assert.throws(() => lab.lab({ ...f.options, localAugmentRegistryEvidence: {} }, { socket: {} }), /exclusive original PW2/)
  through(f, 72)
  const before = f.sent.length
  f.client.socket = {}
  inject(f, 72)
  assert.equal(f.sent.length, before)
  assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.equal(f.backpacked.getCatalog(), undefined)
})

test('a later replacement of the pinned genuine post handler fails before dispatch', { skip: !dir }, () => {
  const { postFrames, make, through, inject } = fixture()
  const f = make()
  through(f, 68)
  const before = f.sent.length
  const replacement = make()
  f.policy.postLogin.set(fw.CHANNEL, replacement.policy.postLogin.get(fw.CHANNEL))
  inject(f, 68)
  assert.equal(f.sent.length, before)
  assert.equal(f.failures[0].code, 'INVALID_FML_SEQUENCE')
  const firstKey = fw.decodeFrameworkConfig(postFrames[0]).key
  assert.equal(f.framework.installed(firstKey), undefined)
  assert.equal(replacement.framework.installed(firstKey), undefined)
})
