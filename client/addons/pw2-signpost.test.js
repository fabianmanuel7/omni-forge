'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { CHANNEL, VERSION, WIRE_ID, decodePw2SignpostJoinNotice } = require('./pw2-signpost')

const decode = frame => decodePw2SignpostJoinNotice(CHANNEL, VERSION, frame)

test('PW2 Signpost projects the one-byte unsigned 206 from registered -50', () => {
  assert.equal(WIRE_ID, (-50 & 0xff))
  const observation = decode(Buffer.from([0xce]))
  assert.deepEqual(observation, { type: 'signpost-play-join-notice' })
  assert.ok(Object.isFrozen(observation))
})

test('PW2 Signpost rejects other registrations, encoded VarInts, trailing data and wrong evidence types', () => {
  for (let i = 0; i < 256; i++) {
    if (i !== WIRE_ID) assert.throws(() => decode(Buffer.from([i])), /PLAY notice frame/)
  }
  for (const frame of [Buffer.alloc(0), Buffer.from([0xce, 0]), Buffer.from([0xce, 1]),
    Buffer.from([0xff, 0xff, 0xff, 0xff, 0x0f]), new Uint8Array([0xce])]) {
    assert.throws(() => decode(frame), /PLAY notice frame/)
  }
  for (const [channel, version] of [['signpost:other', VERSION], [CHANNEL, '0'], [CHANNEL, 1]]) {
    assert.throws(() => decodePw2SignpostJoinNotice(channel, version, Buffer.from([0xce])), /channel or version/)
  }
})

const nativeDir = process.env.OMNI_PW2_SIGNPOST_NATIVE_DIR
test('PW2 Signpost stock registered writer yields the same single-byte observation', { skip: !nativeDir }, () => {
  const frame = fs.readFileSync(path.join(nativeDir, 'signpost-play-join-notice.bin'))
  assert.deepEqual(frame, Buffer.from([0xce]))
  assert.deepEqual(decode(frame), { type: 'signpost-play-join-notice' })
})
