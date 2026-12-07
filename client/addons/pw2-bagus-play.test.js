'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { str } = require('../codecs')
const {
  BAGUS_PLAY_IDS, MAX_BAGUS_LABEL_BYTES, MAX_BAGUS_RESOURCE_BYTES, MAX_BAGUS_PLAY_BYTES, decodePw2BagusPlay
} = require('./pw2-bagus-play')

const frame = (id, ...tail) => Buffer.concat([Buffer.from([id]), ...tail])
const nums = (method, width, values) => {
  const bytes = Buffer.alloc(values.length * width)
  values.forEach((n, i) => bytes[method](n, i * width))
  return bytes
}
const ints = (...n) => nums('writeInt32BE', 4, n)
const floats = (...n) => nums('writeFloatBE', 4, n)
const doubles = (...n) => nums('writeDoubleBE', 8, n)
const position = { x: 12.25, y: 64.5, z: -7.25 }
const dimension = 'minecraft:overworld'
const xyz = doubles(...Object.values(position))
const cameraBody = (distance, duration, amount) => [
  ints(distance, duration), floats(amount), str(dimension), xyz
]
const animation = 'bagus_lib:walk'
const image = 'bagus_lib:textures/gui/dino.png'

const CASES = [
  ['camera', frame(0, ...cameraBody(24, 12, 0.125)),
    { id: 0, kind: 'camera', distance: 24, duration: 12, amount: 0.125, dimension, position }],
  ['entity-camera', frame(2, ints(42), ...cameraBody(30, 16, 0.25)),
    { id: 2, kind: 'entity-camera', entityId: 42, distance: 30, duration: 16, amount: 0.25, dimension, position }],
  ['dialog', frame(4, str('Hola, fósil 🦕')), { id: 4, kind: 'dialog', text: 'Hola, fósil 🦕' }],
  ['image-dialog', frame(5, str('Dino'), str(image), ints(144, 96), floats(0.5)),
    { id: 5, kind: 'image-dialog', text: 'Dino', image, width: 144, height: 96, scale: 0.5 }],
  ['clear-dialogs', frame(7), { id: 7, kind: 'clear-dialogs' }],
  ['animation-start', frame(8, ints(42), str(animation)), { id: 8, kind: 'animation-start', entityId: 42, animation }],
  ['animation-stop', frame(9, ints(42), str(animation)), { id: 9, kind: 'animation-stop', entityId: 42, animation }],
  ['animation-stop-all', frame(10, ints(42)), { id: 10, kind: 'animation-stop-all', entityId: 42 }]
]

test('Bagus Lib keeps typed camera, dialog and animation observations, not raw payloads', () => {
  assert.deepEqual(BAGUS_PLAY_IDS, CASES.map(([, , expected]) => expected.id))
  for (const [name, wire, expected] of CASES) {
    const output = decodePw2BagusPlay(wire)
    assert.deepEqual(output, expected, name)
    assert.ok(Object.isFrozen(output), name)
    if (output.position) assert.ok(Object.isFrozen(output.position), name)
  }
  assert.equal(decodePw2BagusPlay(frame(10, ints(-0x80000000))).entityId, -0x80000000)
  assert.equal(decodePw2BagusPlay(frame(4, str(''))).text, '')
  assert.equal(decodePw2BagusPlay(frame(4, str('\uFEFFx'))).text, '\uFEFFx')
})

test('Bagus Lib leaves unsupported and wrong-type frames closed, including all truncations and trailing bytes', () => {
  for (const id of [1, 3, 6, 11, 128, 255]) {
    assert.throws(() => decodePw2BagusPlay(frame(id)), /Unsupported/)
  }
  for (const [, wire] of CASES) {
    for (let length = 0; length < wire.length; length++) assert.throws(() => decodePw2BagusPlay(wire.subarray(0, length)))
    assert.throws(() => decodePw2BagusPlay(Buffer.concat([wire, Buffer.from([0])])), /trailing/)
  }
  assert.throws(() => decodePw2BagusPlay(new Uint8Array([7])), /length/)
  assert.throws(() => decodePw2BagusPlay(Buffer.alloc(MAX_BAGUS_PLAY_BYTES + 1)), /length/)
})

test('Bagus Lib limits all strings and rejects malformed UTF-8, resource IDs and floats', () => {
  const maxLabel = '🦕'.repeat(MAX_BAGUS_LABEL_BYTES / 4)
  const maxImage = 'a:' + 'b'.repeat(MAX_BAGUS_RESOURCE_BYTES - 2)
  const makeImage = (text, image, scale) => frame(5, str(text), str(image), ints(144, 96), floats(scale))
  const maxImageWire = makeImage(maxLabel, maxImage, 0.5)
  assert.equal(maxImageWire.length, MAX_BAGUS_PLAY_BYTES)
  assert.equal(decodePw2BagusPlay(maxImageWire).text, maxLabel)
  assert.equal(decodePw2BagusPlay(maxImageWire).image, maxImage)
  assert.throws(() => decodePw2BagusPlay(frame(4, str(maxLabel + 'x'))), /VarInt/)
  assert.throws(() => decodePw2BagusPlay(makeImage('x', maxImage + 'b', 0.5)), /VarInt/)
  assert.throws(() => decodePw2BagusPlay(frame(4, Buffer.from([2, 0xc3, 0x28]))), /utf-8/i)
  assert.throws(() => decodePw2BagusPlay(frame(4, Buffer.from([0x81, 0, 0x61]))), /VarInt/)
  for (const badName of ['', 'bad', 'bad:', 'É:x', '\uFEFFa:b', 'a:b\n', 'a:b\r', 'a:b\u2028', 'a:B', 'a:b/c?d']) {
    assert.throws(() => decodePw2BagusPlay(frame(8, ints(42), str(badName))), /resource/)
  }
  assert.throws(() => decodePw2BagusPlay(makeImage('x', image, NaN)), /Nonfinite/)
  assert.throws(() => decodePw2BagusPlay(frame(0, ints(24, 12), floats(0.5), str(dimension),
    doubles(5, Infinity, 32))), /Nonfinite/)
})

const native = process.env.OMNI_PW2_BAGUS_PLAY_DIR
test('stock PW2 Bagus Lib executes eight registered encoders with matching bytes and typed readings', { skip: !native }, () => {
  for (const [name, wire, expected] of CASES) {
    const file = path.join(native, 'bagus-play-' + name + '.bin')
    const stats = fs.statSync(file)
    assert.ok(stats.isFile() && stats.size === wire.length, name)
    const stock = fs.readFileSync(file)
    assert.deepEqual(stock, wire, name)
    assert.deepEqual(decodePw2BagusPlay(stock), expected, name)
  }
})
