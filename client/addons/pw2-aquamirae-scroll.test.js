'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { CHANNEL, VERSION, createPw2LiveAquamiraeScrollHandler: create } = require('./pw2-aquamirae-scroll')
const { inventory } = require('../../evidence/prehistoric-world-2-9.3.0.json')
const effect = { soundId: 'aquamirae:effect.mystery' }
const trap = new Proxy({}, { get: () => assert.fail('no protocol, device, commands or game state access') })
function frame (type) { const b = Buffer.alloc(5); b.writeInt32BE(type, 1); return b }
function rows (file) {
  return readFileSync(join(__dirname, '../../evidence/fixtures', file), 'utf8')
    .trimEnd().split('\n').map(line => line.split('\t')).filter(row => row[0] === CHANNEL)
}

test('stock Aquamirae requires exactly index 0 ScrollMessage with both codecs', () => {
  assert.deepEqual(inventory.channels.filter(([c]) => c === CHANNEL), [[CHANNEL, VERSION, false]])
  assert.deepEqual(rows('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', '1']])
  assert.deepEqual([0, 1, 2, 3].flatMap(i => rows('pw2-native-packets-' + i + '.tsv')),
    [[CHANNEL, '0', '0', 'com.obscuria.aquamirae.network.ScrollMessage', 'unspecified', 'true', 'true']])
})

test('all eight stock sender values request the same fixed sound once per receipt, never gameplay', () => {
  const a = create(); const b = create()
  let count = 0
  const observe = (name, fields) => {
    assert.equal(name, 'pw2_aquamirae_scroll_sound')
    assert.deepEqual(fields, effect)
    assert.ok(Object.isFrozen(fields))
    count++
  }
  assert.equal(a.version, VERSION); assert.ok(Object.isFrozen(a))
  for (const t of [0, 1, 2, 3, 4, 5, 6, 7, 7, 0]) assert.equal(a.play(frame(t), trap, observe), undefined)
  assert.equal(count, 10)
  a.disconnect(); a.disconnect()
  assert.throws(() => a.play(frame(1), trap, observe), /closed/)
  assert.equal(count, 10)
  assert.equal(b.play(frame(1), trap, observe), undefined)
  assert.equal(count, 11)
})

test('invalid index, framing or non-stock effect fail before any observation', () => {
  const h = create(); const received = []
  const obs = e => received.push(e)
  const raw = frame(7)
  for (const bad of [null, Uint8Array.from(raw), '', ...[0, 1, 2, 3, 4].map(n => raw.subarray(0, n)),
    Buffer.concat([raw, Buffer.of(0)]), Buffer.alloc(64 * 1024), Buffer.of(0x80, 0, 0, 0, 0),
    Buffer.of(0, 7, 0, 0, 0), frame(-1), frame(8), frame(-2147483648), frame(2147483647)]) {
    assert.throws(() => h.play(bad, trap, obs), /PW2 Aquamirae scroll/)
  }
  for (let id = 1; id <= 255; id++) {
    const wrong = Buffer.from(raw); wrong[0] = id
    assert.throws(() => h.play(wrong, trap, obs), /frame/)
  }
  assert.deepEqual(received, [])
  h.play(raw, trap, obs)
  assert.deepEqual(received, ['pw2_aquamirae_scroll_sound'])
})

const path = process.env.OMNI_PW2_AQUAMIRAE_SCROLL_VECTORS
test('exact Forge envelope and original Aquamirae writer/reader, including zero and non-emitter wire controls',
  { skip: !path }, () => {
    const rows = readFileSync(path, 'ascii').trimEnd().split('\n')
    const types = [0, 1, 2, 3, 4, 5, 6, 7, -1, 8, -2147483648, 2147483647]
    assert.equal(rows.length, types.length)
    const h = create()
    let emitted = 0
    for (const [i, t] of types.entries()) {
      const parts = rows[i].split(' ')
      assert.deepEqual(parts, ['OMNI_PW2_AQUAMIRAE', String(t), frame(t).toString('hex')])
      const exec = () => h.play(Buffer.from(parts[2], 'hex'), trap, (e, data) => {
        assert.equal(e, 'pw2_aquamirae_scroll_sound')
        assert.deepEqual(data, effect)
        emitted++
      })
      if (t >= 0 && t <= 7) assert.equal(exec(), undefined)
      else assert.throws(exec, /Unsupported PW2 Aquamirae scroll value/)
    }
    assert.equal(emitted, 8)
  })
