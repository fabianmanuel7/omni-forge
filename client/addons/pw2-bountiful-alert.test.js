'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { str, Reader } = require('../codecs')
const { CHANNEL, VERSION, createPw2LiveBountifulAlertHandler: handler } = require('./pw2-bountiful-alert')
const sound = 'minecraft:entity.experience_orb.pickup'
const body = '{"soundEvent":"' + sound + '","volume":1.0,"pitch":1.0}'
const frame = Buffer.concat([Buffer.of(1), str(body)])
const trap = new Proxy({}, { get () { throw Error('no host, UI, or network access allowed') } })
const metadata = Object.freeze({ sound, volume: 1, pitch: 1, toast: 'PERIODIC_NOTIFICATION' })
const rows = f => fs.readFileSync(path.join(__dirname, '../../evidence/fixtures', f), 'utf8')
  .split('\n').map(r => r.split('\t')).filter(r => r[0] === CHANNEL)

test('stock registration is required version 1 and has just the client message ID 1', () => {
  assert.deepEqual([CHANNEL, VERSION], ['bountiful:play_sound_on_client', '1'])
  assert.deepEqual(rows('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', '1']])
  assert.deepEqual([0, 1, 2, 3].flatMap(i => rows('pw2-native-packets-' + i + '.tsv')),
    [[CHANNEL, VERSION, '1', 'io.ejekta.bountiful.content.messages.OnBountyComplete', 'unspecified', 'true', 'true']])
})

test('only the audited sender and fixed, passive metadata are projected; sessions are isolated', () => {
  const a = handler(); const b = handler()
  let count = 0
  const check = (evt, data) => {
    assert.equal(evt, 'pw2_bountiful_completion_alert_requested')
    assert.deepEqual(data, metadata)
    assert.equal(Object.isFrozen(data), true)
    count++
  }
  for (let i = 0; i < 32; i++) assert.equal(a.play(frame, trap, check), undefined)
  a.disconnect(); a.disconnect()
  assert.throws(() => a.play(frame, trap, check), /closed/)
  b.play(frame, trap, check)
  assert.equal(count, 33)
})

test('reject every mutation, arbitrary sound/volume/pitch and non-native JSON forms before report', () => {
  let reports = 0
  const a = handler()
  const bad = [null, new Uint8Array(frame), Buffer.alloc(0), Buffer.alloc(128 * 1024), frame.subarray(1),
    Buffer.concat([Buffer.of(1, (frame[1] | 128), 0), frame.subarray(2)]), Buffer.concat([frame, Buffer.of(0)])]
  for (let i = 0; i < frame.length; i++) {
    const m = Buffer.from(frame)
    m[i] ^= 1; bad.push(m, frame.subarray(0, i))
  }
  for (const s of [body.replace(sound, 'minecraft:entity.cat.purr'), body.replace('1.0', '0.5'),
    body.replace('"pitch":1.0', '"pitch":1.5'), body.replace('1.0', '1'),
    body.replace('{', '{ '), body.replace('{', '{"pitch":0.5,'), body.replace('}', ',"extra":true}')]) {
    bad.push(Buffer.concat([Buffer.of(1), str(s)]))
  }
  for (const value of bad) assert.throws(() => a.play(value, trap, () => reports++), /Invalid PW2/)
  a.play(frame, trap, () => reports++)
  assert.equal(reports, 1)
})

test('original Forge/Kambrik writer-reader-writer: accept sole stock producer, reject three codec-valid controls',
  () => {
    const lines = fs.readFileSync(process.env.OMNI_PW2_BOUNTIFUL_ALERT_VECTORS || path.join(__dirname, 'pw2-bountiful-alert-vectors.txt'), 'ascii').trim().split('\n')
    const controls = [
      ['completion', sound, 1, 1], ['different-sound', 'minecraft:entity.cat.purr', 1, 1],
      ['different-volume', sound, 0.5, 1], ['different-pitch', sound, 1, 1.5]
    ]
    assert.equal(lines.length, controls.length)
    const a = handler()
    controls.forEach(([label, soundEvent, volume, pitch], i) => {
      const m = /^OMNI_PW2_BOUNTIFUL_ALERT ([a-z-]+) ((?:[0-9a-f]{2})+)$/.exec(lines[i])
      assert.ok(m); assert.equal(m[1], label)
      const wire = Buffer.from(m[2], 'hex'); const r = new Reader(wire)
      assert.equal(r.byte(), 1); assert.deepEqual(JSON.parse(r.string()), { soundEvent, volume, pitch }); r.finish()
      if (i) assert.throws(() => a.play(wire, trap), /Invalid PW2/)
      else {
        assert.deepEqual(wire, frame)
        let requested
        a.play(wire, trap, (...args) => { requested = args })
        assert.deepEqual(requested, ['pw2_bountiful_completion_alert_requested', metadata])
      }
    })
  })
