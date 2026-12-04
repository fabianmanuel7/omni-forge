'use strict'

const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { integer, str } = require('../codecs')
const {
  CHANNEL, CHANNEL_VERSION, MODS, CLIENTBOUND, decodeTetraClientbound, createTetraReceiveAdapter
} = require('./tetra-mutil')

const bytes = (...values) => Buffer.from(values)
function i32 (value) {
  const out = Buffer.alloc(4)
  out.writeInt32BE(value)
  return out
}
function i64 (value) {
  const out = Buffer.alloc(8)
  out.writeBigInt64BE(value)
  return out
}
function f32 (value) {
  const out = Buffer.alloc(4)
  out.writeFloatBE(value)
  return out
}
function storePacket (directory, entries, count = entries.length) {
  return Buffer.concat([
    bytes(CLIENTBOUND.DATA), str(directory), i32(count),
    ...entries.flatMap(([key, raw]) => [str(key), str(raw)])
  ])
}

test('uses actual discriminator 9 for the Forge-encoded empty Tetra update, not 2', () => {
  assert.equal(CHANNEL, 'tetra:main')
  assert.equal(CHANNEL_VERSION, '1')
  assert.deepEqual(Object.keys(MODS), ['tetra', 'mutil'])
  const wire = Buffer.from('0907756e6c6f636b7300000000', 'hex')
  assert.deepEqual(decodeTetraClientbound(wire), { kind: 'data', directory: 'unlocks', entries: new Map() })
  const wrong = Buffer.from(wire)
  wrong[0] = 2
  assert.throws(() => decodeTetraClientbound(wrong), /serverbound-only/)
})

test('semantic receive state replaces snapshots by store and writes no response', () => {
  const adapter = createTetraReceiveAdapter()
  const reports = []
  const client = { write () { assert.fail('a receive-only update must not write a response') } }
  const report = (...event) => reports.push(event)
  const first = storePacket('materials', [['tetra:test/old', '{"source":["forgé"]}']])
  const second = storePacket('materials', [['tetra:test/new', '{"tier":3}']])
  const third = storePacket('tiers', [['tetra:iron', '[1,2,3]']])
  assert.equal(adapter.handler.play(first, client, report), undefined)
  assert.equal(adapter.handler.play(second, client, report), undefined)
  assert.equal(adapter.handler.play(third, client, report), undefined)
  assert.deepEqual(adapter.data('materials'), new Map([['tetra:test/new', { tier: 3 }]]))
  assert.deepEqual(adapter.data('tiers'), new Map([['tetra:iron', [1, 2, 3]]]))
  assert.equal(adapter.state().totalWireBytes, second.length + third.length)
  assert.deepEqual(reports, [
    ['tetra_data_synced', { directory: 'materials', entries: 1 }],
    ['tetra_data_synced', { directory: 'materials', entries: 1 }],
    ['tetra_data_synced', { directory: 'tiers', entries: 1 }]
  ])
  const copied = adapter.data('materials')
  assert.ok(Object.isFrozen(copied.get('tetra:test/new')))
  copied.clear()
  assert.equal(adapter.data('materials').size, 1)
  assert.equal(createTetraReceiveAdapter().state().dataSnapshots, 0)
  const rejected = storePacket('materials', [['tetra:test/new', 'not JSON']])
  assert.throws(() => adapter.handler.play(rejected, client, report), /Malformed Tetra JSON/)
  assert.equal(adapter.data('materials').get('tetra:test/new').tier, 3)
})

test('rejects negative, oversized, duplicate, malformed, and unknown data', () => {
  assert.throws(() => decodeTetraClientbound(storePacket('tiers', [], -1)), /entry count/)
  assert.throws(() => decodeTetraClientbound(storePacket('tiers', [], 8193)), /entry count/)
  assert.throws(() => decodeTetraClientbound(storePacket('tiers', [['tetra:dupe', '{}'], ['tetra:dupe', '{}']])), /Duplicate/)
  assert.throws(() => decodeTetraClientbound(storePacket('tiers', [['tetra:bad', '{"incomplete"']])), /Malformed/)
  assert.throws(() => decodeTetraClientbound(storePacket('../tiers', [])), /directory/)
  assert.throws(() => decodeTetraClientbound(storePacket('tiers', [['TETRA:Bad', '{}']])), /resource location/)
  assert.throws(() => decodeTetraClientbound(storePacket('tiers', [['tetra:a', '1e999']])), /invalid number/)
})

test('never accepts trailing or truncated data, or a multi-byte disguise as message ID', () => {
  const b = storePacket('tiers', [['tetra:a', '{"valid":true}']])
  assert.throws(() => decodeTetraClientbound(b.subarray(0, -1)), /end of packet/)
  assert.throws(() => decodeTetraClientbound(Buffer.concat([b, bytes(0)])), /trailing/)
  assert.throws(() => decodeTetraClientbound(bytes(0x89, 0)), /ID 137/)
  assert.throws(() => decodeTetraClientbound(bytes()), /end of packet/)
})

test('decodes mUtil piston update with signed block positions and long timestamp', () => {
  const buffer = Buffer.concat([bytes(1), i32(-77), i32(-20), i32(849), i64(0x1122334455667788n)])
  assert.deepEqual(decodeTetraClientbound(buffer), {
    kind: 'piston_end_time', x: -77, y: -20, z: 849, time: 0x1122334455667788n
  })
  const adapter = createTetraReceiveAdapter()
  adapter.handler.play(buffer)
  assert.equal(adapter.state().pistonTimes.get('-77,-20,849'), 0x1122334455667788n)
})

test('decodes 1.20.1 ItemStack and NBT, and the exact settle slot', () => {
  // TAG_Compound, empty root name, TAG_String named x with content y, end.
  const nbt = Buffer.from('0a00000800017800017900', 'hex')
  const wireItem = Buffer.concat([bytes(1), integer(300), bytes(1), nbt])
  const hone = decodeTetraClientbound(Buffer.concat([bytes(7), wireItem]))
  assert.equal(hone.kind, 'hone_toast')
  assert.equal(hone.stack.wireItemId, 300)
  assert.equal(hone.stack.count, 1)
  assert.equal(hone.stack.nbt.value.x.value, 'y')
  const settle = decodeTetraClientbound(Buffer.concat([bytes(8), wireItem, str('sword/hilt')]))
  assert.equal(settle.slot, 'sword/hilt')
  assert.deepEqual(settle.stack, hone.stack)
  assert.throws(() => decodeTetraClientbound(bytes(7, 17)), /presence/)
  assert.throws(() => decodeTetraClientbound(bytes(7, 1, 4, 0, 0)), /ID or count/)
})

test('records projectile motion and signed big-endian floats', () => {
  const motion = Buffer.concat([bytes(14), integer(300), f32(-0.5), f32(1.25), f32(42)])
  assert.deepEqual(decodeTetraClientbound(motion), { kind: 'projectile_motion', entityId: 300, velocity: [-0.5, 1.25, 42] })
  const adapter = createTetraReceiveAdapter()
  adapter.handler.play(motion)
  assert.deepEqual(adapter.state().projectiles.get(300), [-0.5, 1.25, 42])
  const invalid = Buffer.concat([bytes(14), integer(300), f32(NaN), f32(0), f32(0)])
  assert.throws(() => decodeTetraClientbound(invalid), /motion/)
})

test('mirrors received revenge add and remove in local read-only state', () => {
  const adapter = createTetraReceiveAdapter()
  adapter.handler.play(Buffer.concat([bytes(15), integer(501)]))
  adapter.handler.play(Buffer.concat([bytes(15), integer(500)]))
  assert.deepEqual(adapter.state().revengeTargets, [501, 500])
  adapter.handler.play(Buffer.concat([bytes(16), integer(501)]))
  assert.deepEqual(adapter.state().revengeTargets, [500])
})

test('unsupported particle data, unknown instructions and serverbound booster fail closed', () => {
  assert.throws(() => decodeTetraClientbound(bytes(20)), /particle registry/)
  assert.throws(() => decodeTetraClientbound(bytes(5)), /serverbound-only/)
  assert.throws(() => decodeTetraClientbound(bytes(255)), /ID 255/)
})

const sampleDir = process.env.OMNI_TETRA_FORGE_SAMPLES
test('decodes all 16 authentic Forge-generated exact-JAR stock snapshots', { skip: !sampleDir }, () => {
  const adapter = createTetraReceiveAdapter()
  const files = readdirSync(sampleDir).filter(name => name.endsWith('.bin') && !name.startsWith('event-'))
  let entries = 0
  for (const file of files) {
    const payload = readFileSync(join(sampleDir, file))
    assert.equal(payload[0], 9)
    const update = decodeTetraClientbound(payload)
    assert.equal(update.directory + '.bin', file)
    entries += update.entries.size
    adapter.handler.play(payload)
  }
  assert.equal(files.length, 16)
  assert.equal(entries, 804)
  assert.equal(adapter.state().totalWireBytes, 424931)
})

test('decodes all six additional Forge-encoded synthetic event fixtures', () => {
  const wire = {
    piston: '01ffffffb3ffffffec000003511122334455667788',
    hone: '0701f805020a00000800017800017903000644616d6167650000000000',
    settle: '0801f805020a00000800017800017903000644616d61676500000000000a73776f72642f68696c74',
    projectile: '0eac02bf0000003fa0000042280000',
    revengeAdd: '0ff503',
    revengeRemove: '10f503'
  }
  const decoded = Object.fromEntries(Object.entries(wire).map(([key, value]) => [
    key, decodeTetraClientbound(Buffer.from(value, 'hex'))
  ]))
  assert.equal(decoded.piston.time, 0x1122334455667788n)
  assert.equal(decoded.piston.x, -77)
  assert.equal(decoded.hone.stack.wireItemId, 760)
  assert.equal(decoded.hone.stack.nbt.value.x.value, 'y')
  assert.equal(decoded.hone.stack.nbt.value.Damage.value, 0)
  assert.equal(decoded.hone.stack.count, 2)
  assert.equal(decoded.settle.slot, 'sword/hilt')
  assert.deepEqual(decoded.projectile.velocity, [-0.5, 1.25, 42])
  assert.deepEqual(decoded.revengeAdd, { kind: 'revenge_add', entityId: 501 })
  assert.deepEqual(decoded.revengeRemove, { kind: 'revenge_remove', entityId: 501 })
})
