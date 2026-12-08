'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const mc = require('minecraft-protocol')
const { integer } = require('./codecs')
const { startPw2WorldEntityWitness: start, readPw2ForgeSpawnEnvelope: envelope } = require('./pw2-live-world-entities')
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
function forgeFrame (n, tail = Buffer.from([0xde, 0xad])) {
  const f = Buffer.alloc(4 + 16 + 24 + 3 + 6)
  f.writeInt32BE(n)
  Buffer.from(uid.replaceAll('-', ''), 'hex').copy(f, 4)
  f.writeDoubleBE(65, 28)
  return Buffer.concat([integer(0), integer(1215), f, integer(tail.length), tail])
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
