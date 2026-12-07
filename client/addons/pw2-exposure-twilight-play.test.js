'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { decodePw2ExposureTwilightPlay: decode } = require('./pw2-exposure-twilight-play')

const exposure = 'exposure:packets'
const twilight = 'twilightforest:channel'
const frames = [
  [exposure, 'exposure-play-camera-remove.bin', '0c00010203', { type: 'camera-remove', operatorEntityId: 66051 }],
  [exposure, 'exposure-play-stand-rotations.bin', '0f0000002ac148000041f20000', { type: 'stand-rotations', entityId: 42, yRot: -12.5, xRot: 30.25 }],
  [exposure, 'exposure-play-stand-stop.bin', '100000002a', { type: 'stand-stop', standId: 42 }],
  [twilight, 'twilight-play-progression-on.bin', '0201', { type: 'progression-status', enforce: true }],
  [twilight, 'twilight-play-progression-off.bin', '0200', { type: 'progression-status', enforce: false }],
  [twilight, 'twilight-play-structure-clear.bin', '08', { type: 'structure-protection-clear' }]
]

test('PW2 PLAY samples preserve field order and strictly consume their channel-specific frame', () => {
  for (const [channel, , hex, expected] of frames) {
    const bytes = Buffer.from(hex, 'hex')
    assert.deepEqual(decode(channel, bytes), expected)
    assert.throws(() => decode(channel === exposure ? twilight : exposure, bytes))
    assert.throws(() => decode(channel, bytes.subarray(0, -1)))
    assert.throws(() => decode(channel, Buffer.concat([bytes, Buffer.from([0])])))
  }
  assert.throws(() => decode(twilight, Buffer.from('0202', 'hex')))
  assert.throws(() => decode(twilight, Buffer.from('820001', 'hex')))
  assert.throws(() => decode(exposure, Buffer.from('0f0000002a7f80000041f20000', 'hex')))
  assert.throws(() => decode(exposure, Buffer.from('11', 'hex')), /not implemented/)
})

const capture = process.env.OMNI_PW2_EXPOSURE_TWILIGHT_PLAY_DIR
test('original Exposure and Twilight SimpleChannel encoders emit those six passive vectors', { skip: !capture }, () => {
  for (const [channel, name, hex, expected] of frames) {
    const file = path.join(capture, name)
    assert.equal(fs.statSync(file).size, hex.length / 2, name)
    const bytes = fs.readFileSync(file)
    assert.equal(bytes.toString('hex'), hex, name)
    assert.deepEqual(decode(channel, bytes), expected)
  }
})
