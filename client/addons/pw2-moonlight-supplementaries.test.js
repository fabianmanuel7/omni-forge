'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { integer, str, MAX_PACKET } = require('../codecs')
const { MOONLIGHT, SUPPLEMENTARIES, VERSION, MAX_ENTRIES, MAX_USERNAME_UNITS,
  decodePw2MoonlightSupplementaries } = require('./pw2-moonlight-supplementaries')

const moonlight = payload => decodePw2MoonlightSupplementaries(MOONLIGHT, VERSION, payload)
const supplementaries = payload => decodePw2MoonlightSupplementaries(SUPPLEMENTARIES, VERSION, payload)
const row = (b, name) => Buffer.concat([Buffer.alloc(16, b), str(name)])
const map = (...rows) => Buffer.concat([Buffer.from([2]), integer(rows.length), ...rows])

test('PW2 Moonlight ID 4 is exactly one discriminator; reject other IDs and a body', () => {
  const event = moonlight(Buffer.from([4]))
  assert.deepEqual(event, { type: 'moonlight-play-login-notice' })
  assert.ok(Object.isFrozen(event))
  for (const packet of [[2], [4, 0], [0x84, 0], [255], []]) {
    assert.throws(() => moonlight(Buffer.from(packet)))
  }
})

test('PW2 Supplementaries ID 2 projects only count from empty, ASCII and multibyte fixtures', () => {
  for (const rows of [[], [row(0, 'probe_1')], [row(1, 'Prueba_ñ🦕'), row(2, 'probe_2')]]) {
    const event = supplementaries(map(...rows))
    assert.deepEqual(event, { type: 'supplementaries-play-login-cache', entries: rows.length })
    assert.ok(Object.isFrozen(event))
  }
})

test('PW2 Supplementaries rejects unknown, noncanonical, truncated and trailing bytes', () => {
  const full = map(row(0, 'probe_1'), row(1, 'Prueba_ñ🦕'))
  for (let i = 0; i < full.length; i++) assert.throws(() => supplementaries(full.subarray(0, i)))
  assert.throws(() => supplementaries(Buffer.concat([full, Buffer.alloc(1)])), /trailing/)
  assert.throws(() => supplementaries(Buffer.from([4, 0])), /Unsupported/)
  assert.throws(() => supplementaries(Buffer.from([2, 0x80, 0])), /VarInt/)
  assert.throws(() => supplementaries(map(Buffer.concat([Buffer.alloc(16), Buffer.from([0x80, 0])]))), /VarInt/)
})

test('PW2 Supplementaries rejects duplicate UUIDs, malformed UTF-8 and excessive quotas', () => {
  assert.throws(() => supplementaries(map(row(1, 'one'), row(1, 'two'))), /Duplicate/)
  assert.throws(() => supplementaries(map(Buffer.concat([Buffer.alloc(16), Buffer.from([2, 0xc3, 0x28])]))), /utf-8/i)
  assert.throws(() => supplementaries(Buffer.concat([Buffer.from([2]), integer(MAX_ENTRIES + 1)])), /VarInt/)
  assert.throws(() => supplementaries(map(row(0, 'a'.repeat(MAX_USERNAME_UNITS + 1)))), /too long/)
  assert.throws(() => supplementaries(map(row(0, '€'.repeat(MAX_USERNAME_UNITS + 1)))), /VarInt/)
  assert.throws(() => supplementaries(Buffer.alloc(MAX_PACKET + 1)), /frame size/)
  assert.equal(supplementaries(map(row(0, '€'.repeat(MAX_USERNAME_UNITS)))).entries, 1)
})

test('PW2 observers reject other versions, swapped channels and non-Buffer input', () => {
  assert.throws(() => decodePw2MoonlightSupplementaries(MOONLIGHT, '1', Buffer.from([4])), /version/)
  assert.throws(() => decodePw2MoonlightSupplementaries('other:channel', VERSION, Buffer.from([4])), /channel/)
  assert.throws(() => moonlight(Buffer.from([2, 0])), /Unsupported/)
  assert.throws(() => supplementaries(Buffer.from([4])), /Unsupported/)
  assert.throws(() => moonlight(new Uint8Array([4])), /frame size/)
})

const nativeDir = process.env.OMNI_PW2_MOONLIGHT_SUPPLEMENTARIES_DIR
test('PW2 stock registered Moonlight and Supplementaries writers emit exact passive fixtures', { skip: !nativeDir }, () => {
  const read = file => fs.readFileSync(path.join(nativeDir, file))
  const rows = [
    ['moonlight-login-notice.bin', Buffer.from([4]), moonlight, { type: 'moonlight-play-login-notice' }],
    ['supplementaries-login-empty.bin', map(), supplementaries, { type: 'supplementaries-play-login-cache', entries: 0 }],
    ['supplementaries-login-ascii.bin', map(row(1, 'probe_1')), supplementaries, { type: 'supplementaries-play-login-cache', entries: 1 }],
    ['supplementaries-login-utf8.bin', map(row(2, 'Prueba_ñ🦕')), supplementaries, { type: 'supplementaries-play-login-cache', entries: 1 }]
  ]
  for (const [file, expected, decode, observation] of rows) {
    const frame = read(file)
    assert.deepEqual(frame, expected)
    assert.deepEqual(decode(frame), observation)
  }
})
