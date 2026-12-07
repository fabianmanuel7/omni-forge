'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const {
  CHANNEL, VERSION, DIRECTION, GLOBE_BYTES, GLOBE_ID, inspectPw2SupplementariesGlobe
} = require('./pw2-supplementaries-datapack')

const header = Buffer.of(GLOBE_ID, 10, 0, 0)
const seed = (name = 'seed') => Buffer.concat([Buffer.of(4, 0, 4), Buffer.from(name), Buffer.alloc(8, 0x66)])
const row = (n, color = 0) => {
  const name = Buffer.from('colors_' + n)
  return Buffer.concat([Buffer.of(7, 0, name.length), name, Buffer.of(0, 0, 0, 16), Buffer.alloc(16, color)])
}
const rows = Array.from({ length: 32 }, (_, n) => row(n))
const frame = (entries) => Buffer.concat([header, ...entries, Buffer.of(0)])
const inspect = bytes => inspectPw2SupplementariesGlobe(CHANNEL, VERSION, DIRECTION, bytes)
const expected = { type: 'supplementaries-globe-sync', rows: 32, columns: 16 }
const synthetic = frame([seed(), ...rows])
const changed = (bytes, n, value) => {
  const copy = Buffer.from(bytes)
  copy[n] = value
  return copy
}

test('PW2 globe parser validates the fixed writer schema without retaining colors or seed', () => {
  assert.equal(synthetic.length, GLOBE_BYTES)
  const result = inspect(synthetic)
  assert.ok(Object.isFrozen(result))
  assert.deepEqual(result, expected)
  assert.strictEqual(result, inspect(frame([...[...rows].reverse(), seed()])))
  assert.strictEqual(result, inspect(frame([seed(), ...rows.map((_, n) => row(n, 255 - n))])))
})

test('PW2 globe parser rejects non-stock bounds, repeated fields, alternate names and malformed framing', () => {
  const duplicate = frame([seed(), row(1), ...rows.slice(1)])
  const unknown = frame([seed(), ...rows.slice(0, -1), row(32)])
  const leadingZero = frame([seed(), ...rows.slice(0, -1), row('01')])
  for (const invalid of [duplicate, unknown, leadingZero, frame([seed('hide'), ...rows]),
    synthetic.subarray(1), Buffer.concat([synthetic, Buffer.of(0)]), new Uint8Array(synthetic),
    changed(synthetic, 0, 2), changed(synthetic, 1, 7), changed(synthetic, 3, 1),
    changed(synthetic, synthetic.length - 1, 7), changed(synthetic, header.length + seed().length + 14, 17)]) {
    assert.throws(() => inspect(invalid))
  }
})

test('PW2 globe parser refuses a different channel, version or direction', () => {
  assert.throws(() => inspectPw2SupplementariesGlobe('moonlight:channel', VERSION, DIRECTION, synthetic))
  assert.throws(() => inspectPw2SupplementariesGlobe(CHANNEL, '1', DIRECTION, synthetic))
  assert.throws(() => inspectPw2SupplementariesGlobe(CHANNEL, VERSION, 'PLAY_TO_SERVER', synthetic))
})

const nativeDir = process.env.OMNI_PW2_SUPPLEMENTARIES_DATAPACK_DIR
test('same-boot registered globe writer and detached reader agree with the exact JavaScript shape', { skip: !nativeDir }, () => {
  const first = fs.readFileSync(path.join(nativeDir, 'supplementaries-globe-first.bin'))
  const second = fs.readFileSync(path.join(nativeDir, 'supplementaries-globe-second.bin'))
  assert.notDeepEqual(first, second)
  assert.deepEqual(inspect(first), expected)
  assert.deepEqual(inspect(second), expected)
})
