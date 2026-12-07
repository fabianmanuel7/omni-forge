'use strict'

const { createHash } = require('node:crypto')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { integer, str } = require('../codecs')
const { buildPolicy } = require('../policy')
const {
  CHANNEL, VERSION, CATALOG_BYTES, decodePw2BackpackedCatalog, createPw2BackpackedCatalogSession
} = require('./pw2-backpacked')

const syntheticIds = [
  'bamboo_basket', 'cardboard_box', 'classic', 'cogwheel', 'end_crystal',
  'honey_jar', 'mini_chest', 'piglin_pack', 'rocket', 'sheep_plush',
  'standard', 'trash_can', 'turtle_shell', 'vintage', 'wandering_bag'
].map(n => 'backpacked:' + n)
const frameFrom = (ids = syntheticIds) => Buffer.concat([
  Buffer.from([28]), integer(ids.length),
  ...ids.flatMap((id, i) => [str(id), Buffer.from([i % 2, i === 1 ? 1 : 0])])
])

test('catalog projection preserves wire challenge marker, keeps diagnostic error separate, and derives stock metadata', () => {
  const mutable = frameFrom()
  assert.equal(mutable.length, CATALOG_BYTES)
  const catalog = decodePw2BackpackedCatalog(mutable)
  mutable.fill(255)
  assert.equal(catalog.size, 15)
  assert.deepEqual(catalog.ids, syntheticIds)
  assert.ok(Object.isFrozen(catalog.ids))
  assert.ok(Object.isFrozen(catalog))
  assert.deepEqual(catalog.lookup('backpacked:cardboard_box'), {
    id: 'backpacked:cardboard_box',
    hasUnlockChallenge: true,
    serverMarkedError: true,
    translationKey: 'backpack.backpacked.cardboard_box',
    baseModel: 'backpacked:backpacked/cardboard_box',
    strapsModel: 'backpacked:backpacked/cardboard_box_straps'
  })
  assert.equal(catalog.lookup('backpacked:bamboo_basket').hasUnlockChallenge, false)
  assert.equal(catalog.lookup('backpacked:unknown'), undefined)
  assert.equal(catalog.lookup(undefined), undefined)
})

test('accepts the stock set in sender order and rejects duplicate or foreign keys', () => {
  const reverse = decodePw2BackpackedCatalog(frameFrom([...syntheticIds].reverse()))
  assert.deepEqual(reverse.ids, syntheticIds)
  assert.equal(reverse.lookup('backpacked:vintage').hasUnlockChallenge, true)
  const repeated = [...syntheticIds]
  repeated[2] = repeated[3] // classic and cogwheel have different lengths.
  const duplicatedSameLength = [...syntheticIds]
  duplicatedSameLength[7] = duplicatedSameLength[9] // piglin_pack and sheep_plush.
  const sameLength = frameFrom(duplicatedSameLength)
  assert.equal(sameLength.length, CATALOG_BYTES)
  assert.throws(() => decodePw2BackpackedCatalog(sameLength), /Duplicate/)
  const foreign = [...syntheticIds]
  foreign[2] = 'backpacked:foreign'
  assert.equal(frameFrom(foreign).length, CATALOG_BYTES)
  assert.throws(() => decodePw2BackpackedCatalog(frameFrom(foreign)), /Unknown/)
  assert.throws(() => decodePw2BackpackedCatalog(frameFrom(repeated)), /catalog length/)
})

test('refuses every truncation, trailing data, unsupported discriminator, count and boolean', () => {
  const original = frameFrom()
  for (let n = 0; n < original.length; n++) {
    assert.throws(() => decodePw2BackpackedCatalog(original.subarray(0, n)), /catalog length/)
  }
  assert.throws(() => decodePw2BackpackedCatalog(Buffer.concat([original, Buffer.from([0])])), /catalog length/)
  assert.throws(() => decodePw2BackpackedCatalog(new Uint8Array(original)), /catalog length/)
  const badType = Buffer.from(original)
  badType[0] = 27
  assert.throws(() => decodePw2BackpackedCatalog(badType), /discriminator/)
  const badCount = Buffer.from(original)
  badCount[1] = 0
  assert.throws(() => decodePw2BackpackedCatalog(badCount), /Incomplete/)
  badCount[1] = 16
  assert.throws(() => decodePw2BackpackedCatalog(badCount), /VarInt/)
  for (let i = 1; i <= 2; i++) {
    const badBool = Buffer.from(original)
    badBool[badBool.length - i] = 2
    assert.throws(() => decodePw2BackpackedCatalog(badBool), /Invalid boolean/)
  }
})

test('isolated login candidate validates before replacing local state and does not advertise play', () => {
  const session = createPw2BackpackedCatalogSession()
  const other = createPw2BackpackedCatalogSession()
  assert.equal(session.getCatalog(), undefined)
  assert.throws(() => session.handler.login(Buffer.alloc(360)), /discriminator/)
  assert.equal(session.getCatalog(), undefined)
  assert.deepEqual(session.handler.login(frameFrom()), Buffer.from([27]))
  const installed = session.getCatalog()
  assert.equal(installed.size, 15)
  assert.equal(other.getCatalog(), undefined)
  assert.throws(() => session.handler.login(frameFrom()), /Repeated/)
  assert.equal(session.getCatalog(), installed)
  assert.equal(typeof session.handler.play, 'undefined')
  assert.equal(session.handler.messages, 1)
  assert.equal(session.handler.maxBytes, CATALOG_BYTES)
  assert.equal(session.handler.maxReplyBytes, 1)
  assert.throws(() => buildPolicy({ channels: { [CHANNEL]: VERSION } }, {
    channels: { [CHANNEL]: session.handler }
  }), { code: 'HANDLER_MISSING' })
})

test('original Java stock writer and reply match the captured 15-entry catalog', () => {
  const { backpacked } = require('../../evidence/fixtures/pw2-stock-post-login.json')
  const fixture = Buffer.from(backpacked.hex, 'hex')
  assert.equal(fixture.length, CATALOG_BYTES)
  assert.equal(createHash('sha256').update(fixture).digest('hex'), backpacked.sha256)
  const session = createPw2BackpackedCatalogSession()
  assert.deepEqual(session.handler.login(fixture), Buffer.from(backpacked.ackHex, 'hex'))
  const catalog = session.getCatalog()
  assert.deepEqual(catalog.ids, syntheticIds)
  const withoutChallenge = new Set(['backpacked:classic', 'backpacked:standard', 'backpacked:vintage'])
  for (const id of syntheticIds) {
    assert.equal(catalog.lookup(id).serverMarkedError, false, id)
    assert.equal(catalog.lookup(id).hasUnlockChallenge, !withoutChallenge.has(id), id)
  }
})
