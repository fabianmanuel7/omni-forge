'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createHash } = require('node:crypto')
const { integer, list, str, mapPairs } = require('./codecs')
const { decodePw2LiveTierOrder: decode, CHANNEL, VERSION } = require('./addons/pw2-tier-sorting')
const fixture = require('../evidence/fixtures/pw2-tier-order-native.json')
const { createPw2DetachedReplayLab } = require('./pw2-detached-replay-test-fixture')
const { PW2_DATAPACK_BATCH: batch } = require('./addons/pw2-datapack-batch')
const { datapackRegistries } = require('../evidence/fixtures/pw2-stock-login-requirements.json')
const { syntheticCodec } = require('./addons/pw2-datapack-test-fixture')
const { proto } = require('prismarine-nbt')
const wire = names => Buffer.concat([Buffer.of(0), list(names, str)])
const { order } = fixture
const digest = value => createHash('sha256').update(value).digest('hex')

test('original PW2 Forge writer: pin the tier membership, not a previous boot order', () => {
  assert.equal(digest(wire(order)), fixture.nativeFrameSha256)
  assert.equal(digest([...order].sort().join('\n') + '\n'), fixture.namesSha256)
  assert.deepEqual([fixture.channel, fixture.version, fixture.packetId, fixture.direction],
    [CHANNEL, VERSION, 0, 'PLAY_TO_CLIENT'])
  for (const names of [order, [...order].reverse()]) {
    const buf = wire(names)
    const snapshot = decode(buf)
    buf.fill(0)
    assert.ok(Object.isFrozen(snapshot))
    assert.deepEqual(snapshot, names)
  }
  const badName = order[0].replace(/.$/, 'z')
  const duplicates = [...order]
  assert.equal(order[0].length, order[3].length)
  duplicates[0] = order[3]
  for (const names of [[badName, ...order.slice(1)], duplicates, order.slice(1), [...order, 'mod:unknown']]) {
    assert.throws(() => decode(wire(names)))
  }
  const wrongId = wire(order); wrongId[0] = 1
  const nonAscii = wire(order); nonAscii[3] = 255
  for (const bytes of [null, Buffer.alloc(65537), wrongId, nonAscii, wire(order).subarray(1),
    Buffer.concat([wire(order), Buffer.of(0)])]) assert.throws(() => decode(bytes))
})

const props = { version: '1.20.1', state: 'play', omniLoopbackDiagnostic: true, setSocket () {} }
function start (overrides = {}, properties = {}) {
  const opts = { livePw2TierOrderDecoder: decode, localDatapackBatch: batch, ...overrides }
  const f = createPw2DetachedReplayLab().lab(opts, { ...props, ...properties })
  f.negotiate = (rows = [[CHANNEL, VERSION]]) => f.emit(1,
    Buffer.concat([integer(1), list([], str), mapPairs(rows), list([], str), list(datapackRegistries, str)]))
  f.makePlay = () => f.session.validatePlayStart({
    dimensionCodec: proto.createPacketBuffer('nbt', { ...syntheticCodec(), name: '' })
  })
  f.receive = names => f.client.emit('custom_payload', { channel: CHANNEL, data: wire(names) })
  return f
}

test('live tier receiver is exclusive and refuses a missing version or data before validated PLAY', () => {
  for (const opt of [{ livePw2TierOrderDecoder: () => [] }, { localTierOrderDecoder: decode }, { localDatapackBatch: undefined },
    { localPlayObservers: new Map([[CHANNEL, decode]]) }]) assert.throws(() => start(opt), /exclusive stock loopback PW2 tier/)
  for (const props of [{ setSocket: undefined }, { omniLoopbackDiagnostic: false }, { version: '1.20.2' }]) {
    assert.throws(() => start({}, props), /exclusive stock loopback PW2 tier/)
  }
  const missing = start(); missing.negotiate([])
  assert.equal(missing.failures[0].code, 'NEGOTIATION_INVENTORY_CHANGED')
  assert.equal(missing.sent.length, 0)
  const tooEarly = start(); tooEarly.negotiate(); tooEarly.receive(order)
  assert.equal(tooEarly.failures[0].code, 'INVALID_TIER_PHASE')
  assert.equal(tooEarly.session.getLiveTierOrder(), undefined)
  assert.equal(tooEarly.sent.length, 1)
})

test('negotiated PLAY tier dispatcher stores only the current order; no reply, rollback on bad update and disconnect cleanup', () => {
  const f = start()
  f.negotiate(); f.makePlay()
  assert.throws(() => f.session.validateSessionComplete(), { code: 'MISSING_TIER_SYNC' })
  f.receive(order)
  const first = f.session.getLiveTierOrder()
  assert.deepEqual(first, order)
  f.session.validateSessionComplete()
  const reverse = [...order].reverse()
  f.receive(reverse)
  assert.deepEqual(f.session.getLiveTierOrder(), reverse)
  assert.deepEqual(first, order)
  assert.deepEqual(f.failures, [])
  f.receive([order[3], ...order.slice(1)])
  assert.equal(f.failures[0].code, 'FML_MESSAGE_REJECTED')
  assert.deepEqual(f.session.getLiveTierOrder(), reverse)
  assert.equal(f.sent.length, 1)
  f.client.emit('end')
  assert.equal(f.session.getLiveTierOrder(), undefined)
  const next = start(); next.negotiate(); next.makePlay()
  assert.equal(next.session.getLiveTierOrder(), undefined)
  next.receive(reverse)
  next.session.closeLiveTierOrder()
  next.receive(order)
  assert.equal(next.failures[0].code, 'INVALID_TIER_PHASE')
  assert.equal(next.session.getLiveTierOrder(), undefined)
  assert.equal(next.sent.length, 1)
})
