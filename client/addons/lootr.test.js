'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { integer } = require('../codecs')
const { decodeLootrClientbound, createLootrAdapter } = require('./lootr')
const { CART_TYPE, installLootrEntityRegistry, decodeLootrForgeSpawn, createLootrCartProjection } = require('./lootr-spawn')

const fixture = hex => Buffer.from(hex, 'hex')
const OPEN = fixture('00000002dd')
const CLOSE = fixture('01000002dd')
const MODEL = fixture('02ffffecc000351fec')

const snap = entries => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [] })
const registry = () => installLootrEntityRegistry(snap([['minecraft:pig', 55], [CART_TYPE, 124]]))
const spawn = (typeId = 124) => {
  const fixed = Buffer.alloc(4 + 16 + 24 + 3 + 6)
  fixed.writeInt32BE(733)
  fixture('00112233445566778899aabbccddeeff').copy(fixed, 4)
  fixed.writeDoubleBE(1.25, 20)
  fixed.writeDoubleBE(64.5, 28)
  fixed.writeDoubleBE(-7.75, 36)
  fixed.writeInt16BE(1000, 47)
  fixed.writeInt16BE(-2000, 49)
  fixed.writeInt16BE(4000, 51)
  return Buffer.concat([Buffer.from([0]), integer(typeId), fixed, Buffer.from([0])])
}

test('exact Lootr Java golden packet bytes decode with correct signed fields', () => {
  assert.deepEqual(decodeLootrClientbound(OPEN), { kind: 'open', entityId: 733 })
  assert.deepEqual(decodeLootrClientbound(CLOSE), { kind: 'close', entityId: 733 })
  assert.deepEqual(decodeLootrClientbound(fixture('00fffffd23')), { kind: 'open', entityId: -733 })
  assert.deepEqual(decodeLootrClientbound(MODEL), { kind: 'model', pos: { x: -77, y: -20, z: 849 } })
  assert.deepEqual(decodeLootrClientbound(fixture('028000001ffffff800')), {
    kind: 'model', pos: { x: -33554432, y: -2048, z: 33554431 }
  })
})

test('cart updates only apply to known Lootr carts and never send a message', () => {
  const events = []
  const view = createLootrAdapter({ isKnownLootrCart: id => id === 733 })
  const unknown = fixture('00000000aa')
  const client = { write () { assert.fail('No reply must be sent') } }
  const report = (event, fields) => events.push({ event, ...fields })
  view.handler.play(unknown, client, report)
  assert.equal(view.state().carts.size, 0)
  view.handler.play(OPEN, client, report)
  assert.equal(view.state().carts.get(733), true)
  view.handler.play(CLOSE, client, report)
  assert.equal(view.state().carts.get(733), false)
  assert.deepEqual(events.map(e => [e.entityId, e.opened, e.applied]), [
    [170, true, false], [733, true, true], [733, false, true]
  ])
})

test('block position is projected to signed chunk-section coords and caches stay bounded', () => {
  const view = createLootrAdapter({ maxEntries: 1 })
  view.handler.play(MODEL)
  let dirty = view.state().dirtySections
  assert.deepEqual([...dirty.keys()], ['-5,-2,53'])
  assert.equal(dirty.get('-5,-2,53').generation, 1)
  view.handler.play(fixture('020000000000000000'))
  dirty = view.state().dirtySections
  assert.deepEqual([...dirty.keys()], ['0,0,0'])
  view.clearWorldState()
  assert.equal(view.state().dirtySections.size, 0)
})

test('unknown IDs, truncation and trailing packet bytes cannot mutate state', () => {
  const view = createLootrAdapter()
  for (const packet of [Buffer.from([9]), Buffer.from([0]), Buffer.from([2, 1]),
    Buffer.concat([OPEN, Buffer.from([0])]), Buffer.from([0x80, 0])]) {
    assert.throws(() => view.handler.play(packet))
  }
  assert.equal(view.state().cartEvents, 0)
  assert.equal(view.state().modelUpdates, 0)
})

test('typed Forge spawn requires actual exact registry mapping and rejects other kinds', () => {
  const types = registry()
  const data = decodeLootrForgeSpawn(spawn(), types)
  assert.equal(data.type, CART_TYPE)
  assert.equal(data.entityId, 733)
  assert.equal(data.uuid, '00112233-4455-6677-8899-aabbccddeeff')
  assert.deepEqual(data.pos, { x: 1.25, y: 64.5, z: -7.75 })
  assert.deepEqual(data.velocity, { x: 1000, y: -2000, z: 4000 })
  assert.throws(() => decodeLootrForgeSpawn(spawn(), { lookupType: () => CART_TYPE }), /validated/)
  assert.throws(() => decodeLootrForgeSpawn(spawn(55), types), /only handles/)
  assert.throws(() => decodeLootrForgeSpawn(Buffer.from([1]), types), /only handles/)
  assert.throws(() => decodeLootrForgeSpawn(spawn().subarray(0, -1), types), /end of packet/)
  assert.throws(() => decodeLootrForgeSpawn(Buffer.concat([spawn(), Buffer.from([0])]), types), /trailing/)
  const additional = spawn()
  additional[additional.length - 1] = 1
  assert.throws(() => decodeLootrForgeSpawn(additional, types), /additional/)
  assert.throws(() => installLootrEntityRegistry(snap([['minecraft:pig', 55]])), /Missing/)
  assert.throws(() => installLootrEntityRegistry(snap([['minecraft:pig', 55], [CART_TYPE, 55]])), /duplicated/)
})

test('real typed spawn sequence projects open and close, then discards unloaded IDs', () => {
  const model = createLootrCartProjection(registry())
  model.lootrHandler.play(OPEN)
  assert.equal(model.state().carts.get(733), undefined)
  model.receiveForgeCartSpawn(spawn())
  model.lootrHandler.play(OPEN)
  assert.equal(model.state().carts.get(733), true)
  model.lootrHandler.play(CLOSE)
  assert.equal(model.state().carts.get(733), false)
  model.removeCart(733)
  assert.equal(model.state().known.size, 0)
  assert.equal(model.state().carts.size, 0)
  model.receiveForgeCartSpawn(spawn())
  model.lootrHandler.play(MODEL)
  model.resetWorld()
  assert.equal(model.state().known.size, 0)
  assert.equal(model.state().dirtySections.size, 0)
})

test('full modpack cart lookup validates every modded registry ID against its pinned atlas', () => {
  const { buildPackEntityAtlas } = require('./pack-entity')
  const entities = snap([['minecraft:pig', 55], ['alexsmobs:grizzly_bear', 200], [CART_TYPE, 386]])
  const atlas = buildPackEntityAtlas(entities, snap([]))
  const lookup = installLootrEntityRegistry(entities, atlas)
  assert.equal(lookup.lookupType(200), 'alexsmobs:grizzly_bear')
  assert.equal(decodeLootrForgeSpawn(spawn(386), lookup).entityId, 733)
  assert.throws(() => decodeLootrForgeSpawn(spawn(200), lookup), /only handles/)
  assert.throws(() => installLootrEntityRegistry(snap([
    ['minecraft:pig', 55], ['alexsmobs:grizzly_bear', 201], [CART_TYPE, 386]
  ]), atlas), /differs/)
})

test('PW2 9.3.0 Lootr Java encoder vectors cover both signed extremes and section boundaries', () => {
  // Generated with the exact 0.7.35.94 JAR and the pack's official Forge
  // 47.4.20 FriendlyByteBuf. See fixtures/Pw2LootrWire.java.
  const openMin = fixture('0080000000')
  const closeMax = fixture('017fffffff')
  const maxModel = fixture('027fffffe0000007ff')
  const boundaryModel = fixture('02fffffc3ffffeffff')
  assert.deepEqual(decodeLootrClientbound(openMin), { kind: 'open', entityId: -2147483648 })
  assert.deepEqual(decodeLootrClientbound(closeMax), { kind: 'close', entityId: 2147483647 })
  assert.deepEqual(decodeLootrClientbound(maxModel), {
    kind: 'model', pos: { x: 33554431, y: 2047, z: -33554432 }
  })
  assert.deepEqual(decodeLootrClientbound(boundaryModel), {
    kind: 'model', pos: { x: -16, y: -1, z: -17 }
  })
  const view = createLootrAdapter()
  const client = { write () { assert.fail('Lootr clientbound updates never require a reply') } }
  for (const packet of [openMin, closeMax, maxModel, boundaryModel]) view.handler.play(packet, client)
  assert.equal(view.state().carts.size, 0)
  assert.deepEqual([...view.state().dirtySections.keys()], ['2097151,127,-2097152', '-1,-1,-2'])
})

test('a reused Lootr entity ID cannot inherit the previous cart state', () => {
  const model = createLootrCartProjection(registry(), { maxEntries: 1 })
  model.receiveForgeCartSpawn(spawn())
  model.lootrHandler.play(OPEN)
  assert.equal(model.state().carts.get(733), true)
  const nextCart = spawn()
  // Different entity UUID while retaining the same session-local entity ID.
  nextCart[6] = 0x80
  assert.notEqual(model.receiveForgeCartSpawn(nextCart).uuid, '00112233-4455-6677-8899-aabbccddeeff')
  assert.equal(model.state().carts.has(733), false)
  model.lootrHandler.play(CLOSE)
  assert.equal(model.state().carts.get(733), false)
  assert.throws(() => model.receiveForgeCartSpawn(nextCart.subarray(0, -1)), /end of packet/)
  assert.equal(model.state().carts.get(733), false)
})
