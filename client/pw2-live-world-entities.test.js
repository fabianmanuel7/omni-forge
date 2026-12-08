'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const mc = require('minecraft-protocol')
const { integer } = require('./codecs')
const { startPw2WorldEntityWitness: start, readPw2ForgeSpawnEnvelope: envelope } = require('./pw2-live-world-entities')
const { installPw2WorldEntityTypes: install, CART } = require('./pw2-live-world-entities-authority')
const opts = { state: 'play', version: '1.20.1' }
const encoder = mc.createSerializer({ ...opts, isServer: true })
const decoder = mc.createDeserializer({ ...opts, isServer: false })
function wire (name, params) {
  const buf = encoder.createPacketBuffer({ name, params })
  const result = decoder.parsePacketBuffer(buf)
  assert.equal(result.metadata.size, buf.length)
  assert.equal(result.data.name, name)
  return result.data.params
}
const uid = '90000000-0000-4000-8000-000000000042'
const pos = { x: -1.25, y: 65, z: 1.5, pitch: -1, yaw: 0 }
const login = {
  entityId: 11, worldName: 'minecraft:overworld', worldType: 'minecraft:overworld',
  isHardcore: false, gameMode: 0, previousGameMode: -1, worldNames: ['minecraft:overworld'],
  dimensionCodec: { type: 'compound', name: '', value: {} }, hashedSeed: [0, 0],
  maxPlayers: 10, viewDistance: 6, simulationDistance: 6, reducedDebugInfo: false,
  enableRespawnScreen: true, isDebug: false, isFlat: false, portalCooldown: 0
}
function world () { return start(wire('login', login)) }
function event (w, k, v) { w.observe(k, wire(k, v)) }
function orb (w, n) { event(w, 'spawn_entity_experience_orb', { ...pos, count: 3, entityId: n }) }
function profile (w) { event(w, 'player_info', { action: { add_player: true }, data: [{ uuid: uid, player: { name: 'Companion', properties: [] } }] }) }
function player (w, n) { event(w, 'named_entity_spawn', { ...pos, entityId: n, playerUUID: uid }) }
function respawn (w, dim) {
  event(w, 'respawn', { dimension: dim, worldName: dim, hashedSeed: [0, 0], gamemode: 0, previousGamemode: 0, isDebug: false, isFlat: false, copyMetadata: false, portalCooldown: 0 })
}
function forgeFrame (n, tail = Buffer.from([0xde, 0xad]), typeId = 1215, objectUUID = uid) {
  const f = Buffer.alloc(4 + 16 + 24 + 3 + 6)
  f.writeInt32BE(n)
  Buffer.from(objectUUID.replaceAll('-', ''), 'hex').copy(f, 4)
  f.writeDoubleBE(65, 28)
  return Buffer.concat([integer(0), integer(typeId), f, integer(tail.length), tail])
}

test('wire: joined player + remote player + orb, explicit remove, ID reuse and respawn epochs', () => {
  const w = world()
  assert.equal(w.getById(11).level, w.level)
  const old = w.level
  profile(w); player(w, 42); orb(w, 43)
  assert.equal(w.getById(42).uuid, uid)
  assert.equal(w.getById(43).kind, 'experience-orb')
  event(w, 'player_remove', { players: [uid] })
  assert.equal(w.getById(42).kind, 'remote-player') // list removal isn't entity removal
  event(w, 'entity_destroy', { entityIds: [42, 43] })
  assert.throws(() => w.getById(42), /unproven/)
  orb(w, 42)
  assert.equal(w.getById(42).kind, 'experience-orb')
  respawn(w, 'minecraft:overworld')
  assert.notEqual(w.level, old)
  assert.throws(() => w.getById(42), /unproven/)
  respawn(w, 'minecraft:the_nether')
  assert.equal(w.getById(11).level.dimension, 'minecraft:the_nether')
  w.close(); assert.equal(w.level, null); assert.throws(() => w.getById(11), /closed/)
})

test('wire: vanilla generic spawn and Forge spawn are envelopes, not proven native creations', () => {
  const w = world()
  orb(w, 18)
  event(w, 'spawn_entity', { ...pos, entityId: 44, type: 500, objectUUID: uid, headPitch: 1, objectData: 0, velocity: { x: 2, y: -4, z: 0 } })
  assert.throws(() => w.getById(18), /unproven/)
  assert.equal(w.packetFact(44).typeId, 500)
  assert.throws(() => w.getById(44), /unproven/)
  event(w, 'entity_destroy', { entityIds: [44] })
  const data = forgeFrame(999)
  assert.deepEqual(envelope(data), { entityId: 999, objectUUID: uid, typeId: 1215, extraBytes: 2 })
  event(w, 'custom_payload', { channel: 'fml:play', data })
  assert.equal(w.packetFact(999).kind, 'forge-spawn-envelope')
  assert.throws(() => w.getById(999), /unproven/)
  const fast = Buffer.from(data)
  fast.writeInt16BE(31201, 3 + 4 + 16 + 24 + 3)
  for (const b of [fast, data.subarray(0, -1), Buffer.concat([data, Buffer.of(0)]), Buffer.of(1, 2), Buffer.alloc(65536 + 81)]) {
    assert.throws(() => envelope(b))
  }
})

test('wire: collect/unload or opaque custom message invalidates rather than claiming absence', () => {
  const w = world()
  orb(w, 90)
  event(w, 'collect', { collectedEntityId: 90, collectorEntityId: 11, pickupItemCount: 1 })
  assert.throws(() => w.getById(90), /unproven/)
  orb(w, 90)
  event(w, 'unload_chunk', { chunkX: 0, chunkZ: 0 })
  assert.throws(() => w.getById(90), /unproven/)
  orb(w, 91)
  event(w, 'custom_payload', { channel: 'minecraft:brand', data: Buffer.from('03666d6c', 'hex') })
  assert.equal(w.getById(91).kind, 'experience-orb')
  event(w, 'custom_payload', { channel: 'test:opaque', data: Buffer.of(0) })
  assert.throws(() => w.getById(91), /unproven/)
})

test('invalid profile order, UUID conflict, oversized lists and invalid packets poison previous evidence', () => {
  const w = world()
  assert.throws(() => player(w, 55), /missing PlayerInfo/)
  assert.equal(w.level, null)
  const w2 = world()
  profile(w2); player(w2, 55)
  assert.throws(() => player(w2, 56), /ambiguous UUID/)
  assert.throws(() => w2.getById(55), /closed/)
  const w3 = world()
  assert.throws(() => w3.observe('entity_destroy', { entityIds: Array(4097).fill(7) }), /bound/)
  const w4 = world()
  assert.throws(() => orb(w4, 11), /collides/)
  const w5 = world()
  assert.throws(() => w5.observe('custom_payload', { channel: 'fml:play', data: Buffer.of(0, 1) }))
  assert.throws(() => w5.getById(11), /closed/)
})

test('storage cap is hard; no silent eviction that would fabricate a negative', () => {
  const w = world()
  for (let i = 0; i < 4095; i++) w.observe('spawn_entity_experience_orb', { ...pos, count: 3, entityId: 100 + i })
  assert.throws(() => w.observe('spawn_entity_experience_orb', { ...pos, count: 3, entityId: 5000 }), /bound/)
  assert.equal(w.level, null)
})

const stockRows = fs.readFileSync(path.join(__dirname, 'pw2-live-world-entities-authority.tsv'), 'ascii')
function snapshot () {
  const entries = new Map(stockRows.trimEnd().split('\n').slice(1).map(row => {
    const [name, id] = row.split('\t')
    return [name, Number(id)]
  }))
  return { entries, aliases: new Map(), overrides: new Map(), blocked: [] }
}
function boundWorld (session = {}, s = snapshot()) {
  const entityTypes = install(session, s)
  return { entityTypes, w: start(wire('login', login), { session, entityTypes }) }
}
function forge (w, data) { event(w, 'custom_payload', { channel: 'fml:play', data }) }

test('exact Forge entity type authority agrees with original boot bytes and uses the connection IDs', () => {
  assert.equal(createHash('sha256').update(stockRows, 'ascii').digest('hex'), '14d8daabfee481e201fdbbb410cb395c305f062f134d677010b4e332e8394b23')
  const s = snapshot()
  const originalCartId = s.entries.get(CART)
  const remappedId = 68000
  s.entries.set(CART, remappedId)
  const { w, entityTypes } = boundWorld({}, s)
  s.entries.set(CART, originalCartId) // mutating the source map cannot remap a live witness
  assert.equal(entityTypes.getById(remappedId), entityTypes.getByName(CART))
  assert.equal(entityTypes.getById(originalCartId), undefined)
  forge(w, forgeFrame(70, Buffer.alloc(0), remappedId))
  assert.deepEqual(w.getById(70), { id: 70, level: w.level, kind: 'lootr-cart-spawn', uuid: uid, positive: true, typeId: remappedId, extraBytes: 0, typeName: CART })
  assert.throws(() => forge(w, forgeFrame(71, Buffer.alloc(0), originalCartId)), /not in connected registry/)
  assert.equal(w.level, null)
})

test('bound authority cannot be forged, cross-wired or reused; exact snapshot rejects aliases, overrides and mismatches', () => {
  const session = {}
  const authority = install(session, snapshot())
  const join = wire('login', login)
  assert.throws(() => start(join, { session: {}, entityTypes: authority }), /this connection/)
  assert.throws(() => start(join, { session, entityTypes: { ...authority } }), /this connection/)
  assert.throws(() => start(join, { session }), /this connection/)
  start(join, { session, entityTypes: authority }).close()
  assert.throws(() => start(join, { session, entityTypes: authority }), /unused/)
  assert.throws(() => install(session, snapshot()), /owner/)
  for (const mutate of [
    s => s.entries.set(CART, s.entries.get('minecraft:bee')),
    s => s.entries.set(CART, 0x80000000),
    s => { s.entries.delete('minecraft:bee'); s.entries.set('test:substitute', 200000) },
    s => s.aliases.set(CART, 'minecraft:minecart'),
    s => s.overrides.set(CART, 'fake'),
    s => s.blocked.push(s.entries.get(CART))
  ]) {
    const copy = snapshot()
    mutate(copy)
    assert.throws(() => install({}, copy), /entity type/)
  }
})

test('wire: audited cart positive supports multiple tracked carts, remove, reuse and same-dimension reset', () => {
  const { w, entityTypes } = boundWorld()
  const type = entityTypes.getByName(CART).id
  const second = uid.replace(/42$/, '43')
  forge(w, forgeFrame(42, Buffer.alloc(0), type))
  forge(w, forgeFrame(43, Buffer.alloc(0), type, second))
  assert.equal(w.getById(42).uuid, uid)
  assert.equal(w.getById(43).uuid, second)
  event(w, 'entity_destroy', { entityIds: [42] })
  assert.throws(() => w.getById(42), /unproven/)
  assert.equal(w.getById(43).uuid, second)
  orb(w, 42)
  assert.equal(w.getById(42).kind, 'experience-orb')
  let epoch = w.level
  respawn(w, 'minecraft:overworld')
  assert.notEqual(epoch, w.level)
  assert.throws(() => w.getById(43), /unproven/)
  forge(w, forgeFrame(43, Buffer.alloc(0), type, uid))
  assert.equal(w.getById(43).uuid, uid)
  assert.equal(w.getById(43).level, w.level)
  const otherType = entityTypes.getByName('minecraft:bee').id
  forge(w, forgeFrame(43, Buffer.alloc(0), otherType, second))
  assert.equal(w.packetFact(43).kind, 'forge-spawn-envelope')
  assert.throws(() => w.getById(43), /unproven/)
})

test('unproven wire paths for the exact cart type invalidate rather than manufacture an entity', () => {
  const { w, entityTypes } = boundWorld()
  const type = entityTypes.getByName(CART).id
  assert.throws(() => forge(w, forgeFrame(42, Buffer.of(0), type)), /unrecognized Lootr cart spawn/)
  assert.equal(w.level, null)
  const { w: w2 } = boundWorld()
  assert.throws(() => event(w2, 'spawn_entity', { ...pos, entityId: 42, type, objectUUID: uid, headPitch: 1, objectData: 0, velocity: { x: 0, y: 0, z: 0 } }), /non-Forge spawn path/)
  assert.equal(w2.level, null)
})
