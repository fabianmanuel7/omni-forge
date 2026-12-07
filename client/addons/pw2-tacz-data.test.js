'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { integer, str } = require('../codecs')
const { CHANNEL, MAX_BYTES, createPw2TaCzDataInspector } = require('./pw2-tacz-data')

const names = ['shoot_cool_down', 'melee_cool_down', 'reload_state', 'aiming_progress',
  'draw_cool_down', 'is_aiming', 'sprint_time', 'is_bolting', 'throwable_using']
function mapping (shift = 0) {
  return Buffer.concat([Buffer.from([2, 0, 0, 0, 9]), ...names.flatMap((name, i) =>
    [str('minecraft:living_entity'), str('tacz:' + name), integer((i + shift) % 9)])])
}
const inspect = createPw2TaCzDataInspector(mapping())
const wrap = array => inspect(CHANNEL, Buffer.from(array))

test('session mapping determines ID meaning, does not retain packet storage', () => {
  const original = mapping(2)
  const shifted = createPw2TaCzDataInspector(original)
  original.fill(0)
  const frame = Buffer.from([22, 1, 1, 0, 1])
  const decoded = shifted(CHANNEL, frame)
  frame.fill(255)
  assert.deepEqual(decoded, { entityId: 1, entries: [{ key: 'tacz:is_bolting', value: true }] })
  assert.ok(Object.isFrozen(decoded) && Object.isFrozen(decoded.entries) && Object.isFrozen(decoded.entries[0]))
  assert.throws(() => wrap([22, 1, 1, 0, 1]), /end/)
  assert.throws(() => createPw2TaCzDataInspector(null), /mapping length/)
})

test('signed canonical VarInts include zero, max/min and minus one, no float or 64-bit narrowing', () => {
  assert.deepEqual(wrap([22, 255, 255, 255, 255, 15, 0]), { entityId: -1, entries: [] })
  assert.equal(wrap([22, 128, 128, 128, 128, 8, 1, 8, 255, 255, 255, 255, 7]).entityId, -2147483648)
  assert.equal(wrap([22, 0, 1, 8, 255, 255, 255, 255, 7]).entries[0].value, 2147483647)
  assert.equal(wrap([22, 0, 1, 0, 127, 255, 255, 255, 255, 255, 255, 255]).entries[0].value, 9223372036854775807n)
  assert.equal(wrap([22, 0, 1, 3, 192, 32, 0, 0]).entries[0].value, -2.5)
})

test('partial updates handle nondefault reload, booleans and signed ticks in one frame', () => {
  const wire = Buffer.from('16ac02030200000004fffffffffffffff9050108ffffffff0f', 'hex')
  assert.deepEqual(inspect(CHANNEL, wire), { entityId: 300, entries: [
    { key: 'tacz:reload_state', value: { ordinal: 4, countdown: -7n } },
    { key: 'tacz:is_aiming', value: true }, { key: 'tacz:throwable_using', value: -1 }] })
  for (let i = 0; i < wire.length; i++) assert.throws(() => inspect(CHANNEL, wire.subarray(0, i)))
})

test('reject malformed/cross-channel packets and bounds before exposing any entries', () => {
  const bad = [
    [31, 0, 0], [22, 0, 10], [22, 0, 1, 9], [22, 0, 2, 5, 0, 5, 1],
    [22, 0, 1, 5, 2], [22, 0, 0, 1], [22, 128, 0, 0], [22, 255, 255, 255, 255, 16, 0],
    [22, 0, 1, 8, 255, 255, 255, 255, 255, 0], [22, 0, 1, 2, 0, 0, 0, 5], [22, 0, 1, 3, 1]]
  for (const frame of bad) assert.throws(() => wrap(frame), undefined, frame.join(','))
  assert.throws(() => inspect('tacz:handshake', Buffer.from([22, 0, 0])))
  assert.throws(() => inspect(CHANNEL, new Uint8Array([22, 0, 0])))
  assert.throws(() => inspect(CHANNEL, Buffer.alloc(MAX_BYTES + 1)))
})

const directory = process.env.OMNI_PW2_TACZ_DATA_DIR
test('detached native PW2 original writer/reader with same-boot native LOGIN mapping', { skip: !directory }, () => {
  const read = name => readFileSync(join(directory, name))
  const verified = createPw2TaCzDataInspector(read('early-tacz.bin'))
  const full = read('tacz-data-entity-full.bin')
  assert.equal(full.length, MAX_BYTES)
  const values = [-1, true, -2.5, false, 987654321234n, 0.375, { ordinal: 4, countdown: -987654321234n },
    -9223372036854775808n, 9223372036854775807n]
  assert.deepEqual(verified(CHANNEL, full), { entityId: -123,
    entries: [...names].reverse().map((key, i) => ({ key: 'tacz:' + key, value: values[i] })) })
  assert.deepEqual(verified(CHANNEL, read('tacz-data-entity-subset.bin')),
    { entityId: 42, entries: [{ key: 'tacz:is_bolting', value: true }] })
  for (let length = 0; length < full.length; length++) assert.throws(() => verified(CHANNEL, full.subarray(0, length)))
})
