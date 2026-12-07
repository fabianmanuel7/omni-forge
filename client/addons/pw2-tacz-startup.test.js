'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { integer } = require('../codecs')
const { CHANNEL, VERSION, PART_BYTES, TRANSFER_MAX, FRAME_MAX, inspectPw2TaCzClockFrame,
  createPw2TaCzStartupTransferObserver } = require('./pw2-tacz-startup')

const S2C = 'PLAY_TO_CLIENT'
const C2S = 'PLAY_TO_SERVER'
const frame = (index, compressed, uncompressed, length, id = 1) => Buffer.concat([
  Buffer.from([23]), Buffer.alloc(16, id), integer(index), integer(compressed), integer(uncompressed),
  integer(length), Buffer.alloc(length)
])
const observe = (observer, bytes, direction = S2C) => observer.observe(CHANNEL, VERSION, direction, bytes)

test('PW2 TaCZ original clock request and reply have no serialized timestamp', () => {
  const client = inspectPw2TaCzClockFrame(CHANNEL, VERSION, S2C, Buffer.from([31]))
  assert.deepEqual(client, { type: 'tacz-play-clock-notice' })
  assert.ok(Object.isFrozen(client))
  assert.deepEqual(inspectPw2TaCzClockFrame(CHANNEL, VERSION, C2S, Buffer.from([32])), { type: 'tacz-play-clock-ack-observed' })
  for (const [version, direction, bytes] of [[VERSION, C2S, [31]], [VERSION, S2C, [32]], [VERSION, 'LOGIN_TO_CLIENT', [31]],
    [VERSION, S2C, [31, 0]], [VERSION, S2C, []], ['other', S2C, [31]]]) {
    assert.throws(() => inspectPw2TaCzClockFrame(CHANNEL, version, direction, Buffer.from(bytes)))
  }
})

test('PW2 TaCZ transfer reports only metadata, not identifiers or contents', () => {
  const observer = createPw2TaCzStartupTransferObserver()
  const event = observe(observer, frame(0, 21, 1, 21))
  assert.ok(Object.isFrozen(event))
  assert.deepEqual(event, { type: 'tacz-play-asset-part', index: 0, compressedSize: 21, uncompressedSize: 1,
    partBytes: 21, allPartsObserved: true })
})

test('PW2 TaCZ transfer supports multiple chunks and clears after completion or disconnect', () => {
  const observer = createPw2TaCzStartupTransferObserver()
  const head = frame(0, PART_BYTES + 5, TRANSFER_MAX, PART_BYTES)
  const tail = frame(1, PART_BYTES + 5, TRANSFER_MAX, 5)
  assert.equal(observe(observer, head).allPartsObserved, false)
  assert.equal(observe(observer, tail).allPartsObserved, true)
  assert.throws(() => observe(observer, tail), /Out-of-order/)
  observe(observer, head)
  observer.clear()
  assert.throws(() => observe(observer, tail), /Out-of-order/)
})

test('PW2 TaCZ transfer enforces order, identity, dimensions and clears after mismatch', () => {
  const observer = createPw2TaCzStartupTransferObserver()
  const head = frame(0, PART_BYTES + 5, 1, PART_BYTES)
  const tail = frame(1, PART_BYTES + 5, 1, 5)
  for (const unexpected of [frame(1, PART_BYTES + 5, 1, 5, 2), frame(1, PART_BYTES + 5, 2, 5),
    frame(1, PART_BYTES + 6, 1, 6), frame(2, 2 * PART_BYTES + 5, 1, 5)]) {
    observe(observer, head)
    assert.throws(() => observe(observer, unexpected), /Out-of-order/)
    assert.throws(() => observe(observer, tail), /Out-of-order/)
  }
  observe(observer, head)
  observe(observer, frame(0, PART_BYTES + 5, 1, PART_BYTES, 2))
  assert.equal(observe(observer, frame(1, PART_BYTES + 5, 1, 5, 2)).allPartsObserved, true)
})

test('PW2 TaCZ transfer rejects structural and frame quota errors', () => {
  const observer = createPw2TaCzStartupTransferObserver()
  const valid = frame(0, 1, 1, 1)
  for (const invalid of [valid.subarray(0, -1), Buffer.concat([valid, Buffer.from([0])]), Buffer.from([22]),
    frame(0, 0, 1, 0), frame(0, 1, 0, 1), frame(0, TRANSFER_MAX + 1, 1, 0),
    frame(0, 1, TRANSFER_MAX + 1, 1), frame(256, 1, 1, 1), frame(0, 2, 1, 1),
    frame(1, 2, 1, 1), Buffer.alloc(FRAME_MAX + 1),
    Buffer.concat([valid.subarray(0, 17), Buffer.from([0x80, 0]), valid.subarray(18)])]) {
    assert.throws(() => observe(observer, invalid))
  }
  assert.throws(() => observe(observer, valid, C2S))
})

const nativeDir = process.env.OMNI_PW2_TACZ_STARTUP_DIR
test('PW2 TaCZ stock startup writer fixtures agree with metadata and direction', { skip: !nativeDir }, () => {
  const read = file => fs.readFileSync(path.join(nativeDir, file))
  const server = read('tacz-clock-notice.bin')
  const client = read('tacz-clock-ack.bin')
  assert.deepEqual(server, Buffer.from([31]))
  assert.deepEqual(client, Buffer.from([32]))
  inspectPw2TaCzClockFrame(CHANNEL, VERSION, S2C, server)
  inspectPw2TaCzClockFrame(CHANNEL, VERSION, C2S, client)
  const observer = createPw2TaCzStartupTransferObserver()
  const empty = observe(observer, read('tacz-assets-empty.bin'))
  assert.deepEqual(empty, { type: 'tacz-play-asset-part', index: 0, compressedSize: 21,
    uncompressedSize: 1, partBytes: 21, allPartsObserved: true })
  const head = observe(observer, read('tacz-assets-multipart-0.bin'))
  const tail = observe(observer, read('tacz-assets-multipart-1.bin'))
  assert.equal(head.partBytes, PART_BYTES)
  assert.equal(head.uncompressedSize, PART_BYTES + 128)
  assert.equal(head.allPartsObserved, false)
  assert.equal(tail.index, 1)
  assert.equal(tail.compressedSize, head.compressedSize)
  assert.equal(tail.partBytes + head.partBytes, tail.compressedSize)
  assert.equal(tail.allPartsObserved, true)
})

test('PW2 TaCZ stock loaded aggregate is internally consistent or explicitly absent', { skip: !nativeDir }, () => {
  const data = fs.readFileSync(path.join(nativeDir, 'tacz-assets-stock-shape.tsv'), 'utf8')
  const lines = data.split('\n')
  assert.equal(lines.length, 3)
  assert.equal(lines[0], 'state\tparts\tcompressedBytes\tuncompressedBytes\tmaxExpectedPartBytes')
  assert.equal(lines[2], '')
  const [state, ...values] = lines[1].split('\t')
  assert.ok(['loaded', 'absent', 'empty'].includes(state))
  assert.equal(values.length, 4)
  assert.ok(values.every(value => /^(?:0|[1-9][0-9]{0,7})$/.test(value)))
  const [parts, compressed, uncompressed, maxPart] = values.map(Number)
  if (state === 'loaded') {
    assert.ok(compressed > 0 && compressed <= TRANSFER_MAX)
    assert.ok(uncompressed > 0 && uncompressed <= TRANSFER_MAX)
    assert.equal(parts, Math.ceil(compressed / PART_BYTES))
    assert.equal(maxPart, Math.min(compressed, PART_BYTES))
  } else {
    assert.deepEqual(values, ['0', '0', '0', '0'])
  }
})
