'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { str, integer } = require('../codecs')
const { buildPolicy } = require('../policy')
const { CHANNEL, VERSION, MAX_PLAY_BYTES, SUPPORTED_IDS, decodePw2GeckoLibPlay } = require('./pw2-geckolib-play')

const u8 = n => Buffer.from([n])
const join = (...parts) => Buffer.concat(parts)
const signed = (value, bits) => {
  let n = BigInt.asUintN(bits, BigInt(value))
  const output = []
  while (n >= 128n) {
    output.push(Number(n & 127n) | 128)
    n >>= 7n
  }
  output.push(Number(n))
  return Buffer.from(output)
}
function pos (x, y, z) {
  const buffer = Buffer.alloc(8)
  buffer.writeBigUInt64BE((BigInt.asUintN(26, BigInt(x)) << 38n) |
    (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y)))
  return buffer
}
const fixtureStages = [
  { name: 'fixture.start', loop: 'default', additionalTicks: 0 },
  { name: 'internal.wait', loop: 'play_once', additionalTicks: 4 },
  { name: 'fixture.loop', loop: 'loop', additionalTicks: 0 },
  { name: 'fixture.hold', loop: 'hold_on_last_frame', additionalTicks: 0 }
]

test('GeckoLib 4.8.6 trigger and stop projections retain precise signed singleton IDs and variant selectors', () => {
  const singleton = (id, instanceId, controller, animation) => join(
    u8(id), str('fixture.Singleton'), signed(instanceId, 64), str(controller), str(animation)
  )
  const huge = '9007199254740993'
  const start = decodePw2GeckoLibPlay(singleton(1, huge, '', 'attack'))
  assert.deepEqual(start, {
    id: 1, kind: 'trigger', target: { type: 'singleton', syncableId: 'fixture.Singleton', instanceId: huge },
    controller: '', animation: 'attack'
  })
  const stopped = decodePw2GeckoLibPlay(singleton(2, -9223372036854775808n, '', ''))
  assert.equal(stopped.target.instanceId, '-9223372036854775808')
  assert.equal(stopped.kind, 'stop_trigger')
  assert.equal(stopped.controller, '')
  assert.equal(stopped.animation, '')
  const max = decodePw2GeckoLibPlay(singleton(1, 9223372036854775807n, 'main', 'open'))
  assert.equal(max.target.instanceId, '9223372036854775807')
  assert.ok(Object.isFrozen(start) && Object.isFrozen(start.target))
  assert.doesNotThrow(() => JSON.stringify(stopped))
})

test('GeckoLib 4.8.6 entity variant boolean and packed block positions are decoded independently', () => {
  const entity = decodePw2GeckoLibPlay(join(u8(4), signed(-2, 32), u8(1), str('body'), str('open')))
  assert.deepEqual(entity.target, { type: 'entity', entityId: -2, replaced: true })
  const block = decodePw2GeckoLibPlay(join(u8(8), pos(-33554432, -2048, 33554431), str('door'), str('')))
  assert.deepEqual(block.target, { type: 'block_entity', x: -33554432, y: -2048, z: 33554431 })
  assert.equal(block.animation, '')
  assert.equal(block.controller, 'door')
  assert.equal(block.kind, 'stop_trigger')
  const stop = decodePw2GeckoLibPlay(join(u8(14), pos(15, 2047, -340), str('swing')))
  assert.deepEqual(stop.target, { type: 'block_entity', x: 15, y: 2047, z: -340 })
  assert.equal(stop.kind, 'stop')
  assert.equal(stop.animation, 'swing')
})

test('GeckoLib 4.8.6 stateless animation stages preserve wire labels and normalize built-in loop aliases', () => {
  const loops = ['default', 'false', 'true', 'hold_on_last_frame']
  const stages = join(integer(fixtureStages.length), ...fixtureStages.map((s, i) => (
    join(str(s.name), str(loops[i]), signed(s.additionalTicks, 32))
  )))
  const frame = join(u8(11), signed(300, 32), u8(0), stages)
  const play = decodePw2GeckoLibPlay(frame)
  assert.deepEqual(play.target, { type: 'entity', entityId: 300, replaced: false })
  assert.equal(play.kind, 'play')
  assert.deepEqual(play.stages, fixtureStages.map((s, i) => ({ ...s, wireLoop: loops[i] })))
  frame.fill(255)
  assert.equal(play.stages[0].name, 'fixture.start')
  assert.ok(Object.isFrozen(play.stages) && play.stages.every(Object.isFrozen))
  const empty = join(u8(13), pos(0, 0, 0), integer(0))
  assert.deepEqual(decodePw2GeckoLibPlay(empty).stages, [])
})

test('GeckoLib parser rejects unsupported data tickets, malformed bounds, UTF, booleans, and partial frames', () => {
  const frame = join(u8(4), signed(300, 32), u8(1), str('body'), str('open'))
  for (let i = 0; i < frame.length; i++) assert.throws(() => decodePw2GeckoLibPlay(frame.subarray(0, i)))
  assert.throws(() => decodePw2GeckoLibPlay(join(frame, u8(0))), /trailing/)
  assert.throws(() => decodePw2GeckoLibPlay(new Uint8Array(frame)), /length/)
  assert.throws(() => decodePw2GeckoLibPlay(Buffer.alloc(MAX_PLAY_BYTES + 1)), /length/)
  for (const id of [0, 3, 6, 15, 255]) {
    assert.throws(() => decodePw2GeckoLibPlay(join(u8(id), u8(0))), /discriminator/)
  }
  for (const broken of [
    join(u8(4), signed(0, 32), u8(2), str('body'), str('open')),
    join(u8(4), signed(0, 32), u8(0), integer(1), u8(255), str('open')),
    join(u8(4), signed(0, 32), u8(0), str('a'.repeat(513)), str('open')),
    join(u8(13), pos(0, 0, 0), integer(65)),
    join(u8(13), pos(0, 0, 0), integer(1), str('open'), str('custom_loop'), signed(0, 32)),
    join(u8(1), str('class'), Buffer.from([0x80, 0]), str(''), str('open')),
    join(u8(1), str('class'), Buffer.from([...Array(9).fill(255), 2]), str(''), str('open'))
  ]) {
    assert.throws(() => decodePw2GeckoLibPlay(broken))
  }
  const bom = join(u8(4), signed(300, 32), u8(0), str('\ufeffbody'), str('open'))
  assert.equal(decodePw2GeckoLibPlay(bom).controller, '\ufeffbody')
})

test('GeckoLib candidate does not by itself satisfy a PLAY declaration', () => {
  assert.throws(() => buildPolicy({ channels: { [CHANNEL]: VERSION } }, {
    channels: { [CHANNEL]: { version: VERSION, decode: decodePw2GeckoLibPlay } }
  }), { code: 'HANDLER_MISSING' })
})

const lab = process.env.OMNI_PW2_LIBRARY_PLAY_DIR

test('the original registered GeckoLib writer emits all 12 decoded trigger and stateless PLAY frames', { skip: !lab }, () => {
  const frames = SUPPORTED_IDS.map(id => {
    const file = path.join(lab, 'geckolib-play-' + String(id).padStart(2, '0') + '.bin')
    const stat = fs.statSync(file)
    assert.ok(stat.isFile() && stat.size > 1 && stat.size <= MAX_PLAY_BYTES, file)
    const event = decodePw2GeckoLibPlay(fs.readFileSync(file))
    assert.equal(event.id, id)
    return event
  })
  const map = new Map(frames.map(event => [event.id, event]))
  const tr = { type: 'block_entity', x: -12, y: 64, z: 345 }
  for (const id of [7, 8, 13, 14]) assert.deepEqual(map.get(id).target, tr)
  assert.deepEqual(map.get(4).target, { type: 'entity', entityId: 300, replaced: true })
  assert.deepEqual(map.get(12).target, { type: 'entity', entityId: 300, replaced: true })
  assert.equal(map.get(1).target.syncableId, 'fixture.Singleton')
  assert.equal(map.get(1).target.instanceId, '9007199254740993')
  assert.equal(map.get(2).target.instanceId, '-42')
  for (const id of [1, 4, 7]) assert.equal(map.get(id).animation, 'fixture.start')
  for (const id of [2, 5, 8]) {
    assert.equal(map.get(id).controller, '')
    assert.equal(map.get(id).animation, '')
  }
  for (const id of [9, 11, 13]) {
    assert.deepEqual(map.get(id).stages.map(({ wireLoop, ...stage }) => stage), fixtureStages)
  }
  for (const id of [10, 12, 14]) assert.equal(map.get(id).animation, 'fixture.loop')
})
