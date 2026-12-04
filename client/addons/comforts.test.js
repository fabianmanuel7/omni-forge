'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
  MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, SHA256,
  decodeComfortsClientbound, createComfortsReceiveAdapter
} = require('./comforts')

const autoSleep = Buffer.from('0000000539ffffecc000351fec', 'hex')
const placeBag = Buffer.from('010000053901c2998000c19c00004454480005ffffecc000351fec01', 'hex')
const expectedPos = { x: -77, y: -20, z: 849 }

function encodeTestBlockPos (x, y, z) {
  const out = Buffer.alloc(8)
  const packed = (BigInt.asUintN(26, BigInt(x)) << 38n) |
    (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y))
  out.writeBigUInt64BE(packed)
  return out
}

test('exact Comforts metadata and real Forge auto-sleep codec', () => {
  assert.equal(MOD_ID, 'comforts')
  assert.equal(MOD_VERSION, '6.4.0+1.20.1')
  assert.equal(CHANNEL, 'comforts:main')
  assert.equal(CHANNEL_VERSION, '1')
  assert.equal(SHA256, '56398103e0e3821c98f21a5b556d57deb0686b9f50868b4278ecb73cc9d2f42c')
  assert.deepEqual(decodeComfortsClientbound(autoSleep), { kind: 'auto_sleep', entityId: 1337, position: expectedPos })
})

test('decodes real Forge place-bag wire floats and enums', () => {
  const decoded = decodeComfortsClientbound(placeBag)
  assert.deepEqual(decoded, {
    kind: 'place_bag', entityId: 1337, hand: 'off_hand',
    hit: { x: -76.75, y: -19.5, z: 849.125 },
    direction: 'east', position: expectedPos, inside: true
  })
  assert.ok(Object.isFrozen(decoded.hit))
  assert.ok(Object.isFrozen(decoded.position))
})

test('packed coordinates retain signed 26/12/26 bits including extrema', () => {
  for (const example of [
    { x: -33554432, y: -2048, z: 33554431 },
    { x: 33554431, y: 2047, z: -33554432 }
  ]) {
    const payload = Buffer.concat([autoSleep.subarray(0, 5), encodeTestBlockPos(example.x, example.y, example.z)])
    assert.deepEqual(decodeComfortsClientbound(payload).position, example)
  }
})

test('strictly rejects missing, trailing, unknown and noncanonical fields', () => {
  const badId = Buffer.from(autoSleep)
  badId[0] = 3
  const badEntityId = Buffer.from(autoSleep)
  badEntityId.writeInt32BE(-1, 1)
  const badHand = Buffer.from(placeBag)
  badHand[5] = 2
  const badDirection = Buffer.from(placeBag)
  badDirection[18] = 6
  const badFlag = Buffer.from(placeBag)
  badFlag[27] = 2
  const badFloat = Buffer.from(placeBag)
  badFloat.writeFloatBE(Infinity, 6)
  const noncanonicalHand = Buffer.concat([placeBag.subarray(0, 5), Buffer.from([0x81, 0]), placeBag.subarray(6)])
  assert.throws(() => decodeComfortsClientbound(badId), /Unknown Comforts packet ID 3/)
  assert.throws(() => decodeComfortsClientbound(badEntityId), /Invalid Comforts entity ID/)
  assert.throws(() => decodeComfortsClientbound(badHand), /Invalid VarInt/)
  assert.throws(() => decodeComfortsClientbound(badDirection), /Invalid VarInt/)
  assert.throws(() => decodeComfortsClientbound(badFlag), /Invalid boolean/)
  assert.throws(() => decodeComfortsClientbound(badFloat), /Invalid Comforts hit/)
  assert.throws(() => decodeComfortsClientbound(noncanonicalHand), /Invalid VarInt/)
  assert.throws(() => decodeComfortsClientbound(placeBag.subarray(0, -1)), /end of packet/)
  assert.throws(() => decodeComfortsClientbound(Buffer.concat([autoSleep, Buffer.from([0])])), /trailing packet/)
})

test('retains defensive per-session observations and emits no reply', () => {
  const adapter = createComfortsReceiveAdapter()
  const report = []
  const options = { write () { assert.fail('server-authoritative receive adapter must never write') } }
  assert.equal(adapter.handler.play(autoSleep, options, (...args) => report.push(args)), undefined)
  assert.equal(adapter.handler.play(placeBag, options, (...args) => report.push(args)), undefined)
  assert.deepEqual(report, [
    ['comforts_auto_sleep_observed', { entityId: 1337 }],
    ['comforts_place_bag_observed', { entityId: 1337, hand: 'off_hand' }]
  ])
  assert.deepEqual(adapter.state().autoSleepPositions.get(1337), expectedPos)
  assert.equal(adapter.state().latestBagPlacement.get(1337).direction, 'east')
  adapter.state().autoSleepPositions.clear()
  assert.equal(adapter.state().autoSleepPositions.size, 1)
  assert.equal(adapter.state().received, 2)
  assert.throws(() => adapter.handler.play(Buffer.from([255]), options), /Unknown Comforts packet ID/)
  assert.equal(adapter.state().received, 2)
  assert.equal(createComfortsReceiveAdapter().state().received, 0)
})

test('local entity telemetry has a bounded independent retention per packet type', () => {
  const adapter = createComfortsReceiveAdapter()
  adapter.handler.play(placeBag)
  const event = Buffer.from(autoSleep)
  for (let index = 0; index < 260; index++) {
    event.writeInt32BE(index, 1)
    adapter.handler.play(event)
  }
  const state = adapter.state()
  assert.equal(state.autoSleepPositions.size, 256)
  assert.equal(state.autoSleepPositions.has(3), false)
  assert.equal(state.autoSleepPositions.has(4), true)
  assert.equal(state.autoSleepPositions.has(259), true)
  assert.equal(state.latestBagPlacement.size, 1)
})
