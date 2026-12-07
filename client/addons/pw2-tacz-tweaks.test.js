'use strict'

const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const test = require('node:test')
const {
  CHANNEL, VERSION, MAX_CONFIG_FRAME_BYTES, decodePw2TaczTweaksConfig, createPw2TaczTweaksEarlyLogin
} = require('./pw2-tacz-tweaks')

// Original SimpleChannel login writer, from the stock disposable server. The
// headless client sends no reply. This byte fixture never requires an account.
const { tweaksHex } = require('../../evidence/fixtures/pw2-stock-early-login.json')
const FIXTURE = Buffer.from(tweaksHex, 'hex')
const FIXTURE_SHA256 = '4e7b251931d0486e2839c4cb004dd13fc83b9f2a0a548b71d715ac9cb449f581'
const REPORTED_WIRE_LENGTH = 443
const reframe = body => {
  const h = Buffer.alloc(5)
  h.writeInt32BE(body.length, 1)
  return Buffer.concat([h, body])
}

test('decodes the actual 2.15.0 writer shape and stock settings', () => {
  assert.equal(FIXTURE.length, REPORTED_WIRE_LENGTH)
  assert.equal(crypto.createHash('sha256').update(FIXTURE).digest('hex'), FIXTURE_SHA256)
  assert.equal(CHANNEL, 'tacztweaks:handshake')
  assert.equal(VERSION, '2.15')
  const state = decodePw2TaczTweaksConfig(FIXTURE)
  assert.equal(Object.getPrototypeOf(state), null)
  assert.ok(Object.isFrozen(state))
  assert.equal(Object.keys(state).length, 93)
  assert.ok(Object.isFrozen(state['gun.reloadDiscardsMagazineExclusions']))
  assert.deepEqual(state['gun.reloadDiscardsMagazineExclusions'], ['tacz:m870', 'tacz:db_short', 'tacz:db_long'])
  assert.equal(state['modifiers.damage.addend'], 0)
  assert.equal(state['modifiers.damage.multiplier'], 1)
  assert.equal(state['modifiers.damage.function'], '')
})

test('does not depend on the stock SHA to decode compatible scalar changes', () => {
  const altered = Buffer.from(FIXTURE)
  altered[5] ^= 1
  assert.notEqual(
    decodePw2TaczTweaksConfig(altered)['gun.shootWhileSprinting'],
    decodePw2TaczTweaksConfig(FIXTURE)['gun.shootWhileSprinting']
  )
})

test('fails closed on every truncated frame and rejects excess, bad ID and lengths', () => {
  for (let i = 0; i < FIXTURE.length; i++) {
    assert.throws(() => decodePw2TaczTweaksConfig(FIXTURE.subarray(0, i)))
  }
  const extra = reframe(Buffer.concat([FIXTURE.subarray(5), Buffer.from([0])]))
  assert.throws(() => decodePw2TaczTweaksConfig(extra), /trailing/i)
  const wrongId = Buffer.from(FIXTURE)
  wrongId[0]++
  assert.throws(() => decodePw2TaczTweaksConfig(wrongId), /discriminator/)
  const badLength = Buffer.from(FIXTURE)
  badLength.writeInt32BE(-1, 1)
  assert.throws(() => decodePw2TaczTweaksConfig(badLength), /body length/)
  assert.throws(() => decodePw2TaczTweaksConfig(Buffer.alloc(MAX_CONFIG_FRAME_BYTES + 1)), /frame length/)
})

test('rejects config formulas and malformed registered settings instead of discarding or applying them', () => {
  const config = FIXTURE.subarray(5)
  const badBool = Buffer.from(FIXTURE)
  badBool[5] = 2
  assert.throws(() => decodePw2TaczTweaksConfig(badBool), /boolean/i)
  const badList = Buffer.from(FIXTURE)
  badList[9] = 65
  assert.throws(() => decodePw2TaczTweaksConfig(badList), /VarInt/i)
  // Four switches, a list of three resource strings, four more switches;
  // the first modifier follows with its two doubles and an empty function.
  const listWidth = 1 + ['tacz:m870', 'tacz:db_short', 'tacz:db_long'].reduce((sum, key) => sum + 1 + key.length, 0)
  const firstModifier = 8 + listWidth
  const firstFormula = firstModifier + 16
  assert.equal(config[firstFormula], 0)
  const nonfinite = Buffer.from(FIXTURE)
  nonfinite.writeDoubleBE(Infinity, firstModifier + 5)
  assert.throws(() => decodePw2TaczTweaksConfig(nonfinite), /number/)
  const unsupportedFormula = reframe(Buffer.concat([
    config.subarray(0, firstFormula), Buffer.from([1, 120]), config.subarray(firstFormula + 1)
  ]))
  assert.throws(() => decodePw2TaczTweaksConfig(unsupportedFormula), /Unsupported Tweaks config formula/)
})

test('validated config is delivered to the caller without any login reply', () => {
  assert.throws(() => createPw2TaczTweaksEarlyLogin(), /application sink/)
  const snapshots = []
  const handler = createPw2TaczTweaksEarlyLogin(value => snapshots.push(value))
  assert.equal(handler.version, VERSION)
  assert.equal(handler.reply, 'none')
  assert.equal(handler.decode(FIXTURE), undefined)
  assert.equal(snapshots.length, 1)
  assert.deepEqual(snapshots[0], decodePw2TaczTweaksConfig(FIXTURE))
  assert.throws(() => handler.decode(FIXTURE.subarray(0, -1)))
  assert.equal(snapshots.length, 1)
})
