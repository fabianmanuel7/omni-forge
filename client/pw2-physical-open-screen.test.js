'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const protocol = require('minecraft-protocol')
const { integer, str } = require('./codecs')
const { readPw2PhysicalOpenScreen } = require('./pw2-physical-open-screen')
const { createPw2CandidateProfile } = require('./pw2-candidate-profile')
const { runSession } = require('./session')
const { buildPolicy } = require('./policy')

function fixture (inventoryType = 254, windowId = 100) {
  const version = '1.20.1'
  const serializer = protocol.createSerializer({ state: 'play', isServer: true, version })
  const parser = protocol.createDeserializer({ state: 'play', isServer: false, version })
  const params = { windowId, inventoryType, windowTitle: JSON.stringify({ translate: 'container.enchant' }) }
  const wire = serializer.createPacketBuffer({ name: 'open_window', params })
  const native = parser.parsePacketBuffer(wire)
  return { params, wire, raw: native.buffer, full: native.fullBuffer, meta: { ...native.metadata, name: 'open_window', state: 'play' } }
}

test('exact protocol 763 OpenScreen is bounded to the current stack and physical bytes', () => {
  const { params, meta, raw, full } = fixture()
  assert.deepEqual(readPw2PhysicalOpenScreen(params, meta, raw, full), { windowId: 100, inventoryType: 254 })
  assert.throws(() => readPw2PhysicalOpenScreen(params, meta, raw, Buffer.from(raw)), /complete/)
  assert.throws(() => readPw2PhysicalOpenScreen(params, { ...meta, state: 'login' }, raw, full), /complete/)
  assert.throws(() => readPw2PhysicalOpenScreen({ ...params, inventoryType: 253 }, meta, raw, full), /match/)
  assert.throws(() => readPw2PhysicalOpenScreen({ ...params, windowTitle: '' }, meta, raw, full), /match/)
})

test('trailing data, normalization, wrong discriminator and zero cannot arm an Easy Magic window', () => {
  const { params, meta, wire } = fixture(2, 1)
  const junkFrames = [
    Buffer.concat([wire, Buffer.of(9)]),
    Buffer.concat([Buffer.of(0x30, 0x81, 0), integer(2), str(params.windowTitle)]),
    Buffer.from(wire).fill(0x31, 0, 1),
    Buffer.from(wire).fill(0, 1, 2)
  ]
  for (const corrupt of junkFrames) {
    assert.throws(() => readPw2PhysicalOpenScreen(params, { ...meta, size: corrupt.length }, corrupt, corrupt))
  }
  for (const windowTitle of ['{', 'null', '[]']) {
    const corrupt = Buffer.concat([Buffer.of(0x30, 1, 2), str(windowTitle)])
    assert.throws(() => readPw2PhysicalOpenScreen({ ...params, windowTitle },
      { ...meta, size: corrupt.length }, corrupt, corrupt))
  }
})

test('JEArchaeology and Easy Magic cannot start with a default or unauthenticated registry source', async () => {
  const def = createPw2CandidateProfile()
  assert.equal(def.profile.channels?.['jearchaeology:jea'], undefined)
  assert.equal(def.profile.channels?.['easymagic:1'], undefined)
  for (const [opt, name, code] of [
    ['liveEasyMagic', 'easymagic:1', 'INVALID_PW2_EASY_MAGIC_MODE'],
    ['liveJeArchaeology', 'jearchaeology:jea', 'INVALID_PW2_JEARCHAEOLOGY_MODE']
  ]) {
    const candidate = createPw2CandidateProfile({ [opt]: true })
    assert.deepEqual(candidate.profile.channels, { [name]: '1' })
    assert.throws(() => buildPolicy(candidate.profile, {
      ...candidate.handlers, channels: { [name]: { version: '1', play () {} } }
    }), { code: 'HANDLER_MISSING' })
    await assert.rejects(runSession({ username: 'PW2OfflineLab', localTest: true, profile: candidate.profile }, {
      handlers: candidate.handlers,
      protocol: { ping () { return assert.fail('Opened STATUS with missing live mode') } }
    }), { code })
  }
})
