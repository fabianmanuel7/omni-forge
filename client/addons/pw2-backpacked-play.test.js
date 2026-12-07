'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { integer, str } = require('../codecs')
const { buildPolicy } = require('../policy')
const { decodePw2BackpackedCatalog } = require('./pw2-backpacked')
const { CHANNEL, VERSION, MAX_FRAME_BYTES, createPw2BackpackedPlayProjection } = require('./pw2-backpacked-play')

const { backpacked } = require('../../evidence/fixtures/pw2-stock-post-login.json')
const catalog = decodePw2BackpackedCatalog(Buffer.from(backpacked.hex, 'hex'))
const names = ['backpacked:wandering_bag', 'backpacked:bamboo_basket']
const unlock = 'backpacked:cardboard_box'
const signed = n => { const out = Buffer.alloc(4); out.writeInt32BE(n); return out }
const tracker = ids => Buffer.concat([Buffer.from([5]), signed(ids.length), ...ids.map(str)])

test('tracker reports additive unlock observations without clearing previous entries', () => {
  const p = createPw2BackpackedPlayProjection(catalog)
  assert.equal(p.hasTracker(), false)
  const captured = tracker(names)
  assert.deepEqual(p.ingest(captured), { kind: 'tracker', count: 2 })
  captured.fill(255)
  assert.equal(p.hasTracker(), true)
  assert.deepEqual(p.unlockedIds(), [names[1], names[0]])
  assert.deepEqual(p.ingest(tracker([])), { kind: 'tracker', count: 0 })
  assert.deepEqual(p.unlockedIds(), [names[1], names[0]])
  assert.ok(Object.isFrozen(p.unlockedIds()))
  assert.equal(tracker(catalog.ids).length, MAX_FRAME_BYTES)
  p.ingest(tracker([...catalog.ids].reverse()))
  assert.deepEqual(p.unlockedIds(), catalog.ids)
})

test('cosmetic unlock deltas are idempotent and do not imply a complete tracker event', () => {
  const p = createPw2BackpackedPlayProjection(catalog)
  const delta = Buffer.concat([Buffer.from([6]), str(unlock)])
  assert.deepEqual(p.ingest(delta), { kind: 'unlock', id: unlock, added: true })
  assert.deepEqual(p.ingest(delta), { kind: 'unlock', id: unlock, added: false })
  assert.equal(p.hasTracker(), false)
  assert.deepEqual(p.unlockedIds(), [unlock])
  const next = createPw2BackpackedPlayProjection(catalog)
  assert.deepEqual(next.unlockedIds(), [])
})

test('trader IDs are observed without creating entities, changing unlocks or advertising PLAY', () => {
  assert.throws(() => createPw2BackpackedPlayProjection(undefined), /installed stock catalog/)
  const p = createPw2BackpackedPlayProjection(catalog)
  assert.deepEqual(p.ingest(Buffer.concat([Buffer.from([9]), signed(300)])), { kind: 'trader-backpack', entityId: 300 })
  assert.deepEqual(p.unlockedIds(), [])
  assert.equal(typeof p.play, 'undefined')
  assert.throws(() => buildPolicy({ channels: { [CHANNEL]: VERSION } }, {
    channels: { [CHANNEL]: { ...p, version: VERSION } }
  }), { code: 'HANDLER_MISSING' })
})

test('truncation and malformed, unsupported, duplicate, foreign or noncanonical frames do not mutate state', () => {
  const p = createPw2BackpackedPlayProjection(catalog)
  const input = tracker(names)
  for (let n = 0; n < input.length; n++) assert.throws(() => p.ingest(input.subarray(0, n)))
  assert.throws(() => p.ingest(new Uint8Array(input)), /length/)
  assert.throws(() => p.ingest(Buffer.concat([input, Buffer.from([0])])), /trailing/)
  assert.throws(() => p.ingest(Buffer.alloc(MAX_FRAME_BYTES + 1)), /length/)
  assert.throws(() => p.ingest(tracker([unlock, unlock])), /Duplicate/)
  assert.throws(() => p.ingest(tracker([unlock, 'backpacked:not_stock'])), /Unknown/)
  assert.throws(() => p.ingest(tracker([unlock, '\ufeff' + names[0]])), /Unknown/)
  assert.throws(() => p.ingest(Buffer.concat([Buffer.from([5]), signed(-1)])), /count/)
  assert.throws(() => p.ingest(Buffer.concat([Buffer.from([5]), signed(16)])), /count/)
  assert.throws(() => p.ingest(Buffer.concat([Buffer.from([9]), signed(-1)])), /entity ID/)
  const nonCanonicalLength = Buffer.from([0x80 | unlock.length, 0])
  assert.throws(() => p.ingest(Buffer.concat([Buffer.from([6]), nonCanonicalLength, Buffer.from(unlock)])), /VarInt/)
  assert.throws(() => p.ingest(Buffer.concat([Buffer.from([6]), str(unlock), integer(0)])), /trailing/)
  assert.throws(() => p.ingest(Buffer.from([28, 0])), /Unsupported/)
  assert.equal(p.hasTracker(), false)
  assert.deepEqual(p.unlockedIds(), [])
  p.ingest(input)
  assert.deepEqual(p.unlockedIds(), [names[1], names[0]])
})

// Whole original Java Forge SimpleChannel frames, generated in the
// disposable stock boot without creating a login or connection.
const javaFrame = Object.freeze({
  empty: '0500000000',
  tracker: '0500000002186261636b7061636b65643a77616e646572696e675f626167186261636b7061636b65643a62616d626f6f5f6261736b6574',
  unlock: '06186261636b7061636b65643a63617264626f6172645f626f78',
  trader: '090000012c',
})

test('original Backpacked Java writers for the tracker, unlock and tracking event match the projection', () => {
  const p = createPw2BackpackedPlayProjection(catalog)
  assert.deepEqual(p.ingest(Buffer.from(javaFrame.empty, 'hex')), { kind: 'tracker', count: 0 })
  assert.deepEqual(p.ingest(Buffer.from(javaFrame.tracker, 'hex')), { kind: 'tracker', count: 2 })
  assert.deepEqual(p.ingest(Buffer.from(javaFrame.unlock, 'hex')), { kind: 'unlock', id: unlock, added: true })
  assert.deepEqual(p.ingest(Buffer.from(javaFrame.trader, 'hex')), { kind: 'trader-backpack', entityId: 300 })
  assert.deepEqual(p.unlockedIds(), [names[1], unlock, names[0]])
})
