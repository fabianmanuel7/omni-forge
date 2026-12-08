'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const mc = require('minecraft-protocol')
const { startPw2LostAetherObservation: start } = require('./pw2-lost-aether')
const { installPw2WorldEntityTypes: install, bindPw2CompactWorldEntityTypes: bindCompact } = require('../pw2-live-world-entities-authority')
const baseline = readFileSync(join(__dirname, '../pw2-live-world-entities-authority.tsv'), 'utf8')
const ver = { state: 'play', version: '1.20.1' }
const serializer = mc.createSerializer({ ...ver, isServer: true })
const deserializer = mc.createDeserializer({ ...ver, isServer: false })
const login = { entityId: 17, worldName: 'minecraft:overworld' }
const cow = 'aether:flying_cow'; const pig = 'aether:phyg'
const uuid = suffix => '11111111-0000-4000-8000-' + suffix.toString(16).padStart(12, '0')
function snapshot (rows = baseline) {
  return {
    entries: new Map(rows.trimEnd().split('\n').slice(1).map(line => {
      const [name, id] = line.split('\t')
      return [name, Number(id)]
    })), overrides: new Map(), aliases: new Map(), blocked: []
  }
}
function setup (s = snapshot()) {
  const session = {}; const entityTypes = install(session, s)
  return { observer: start(login, { session, entityTypes }), session, entityTypes }
}
function wireSpawn (authority, id, type, u, override = {}) {
  const p = { entityId: id, objectUUID: u, type: authority.getByName(type).id,
    x: 2.25, y: 64, z: -7, yaw: -1, pitch: 127, headPitch: -128,
    velocity: { x: -31200, y: 0, z: 31200 }, objectData: 0, ...override }
  const b = serializer.createPacketBuffer({ name: 'spawn_entity', params: p })
  const parsed = deserializer.parsePacketBuffer(b)
  assert.equal(parsed.metadata.size, b.length)
  assert.equal(parsed.data.name, 'spawn_entity')
  return parsed.data.params
}
function wing (id, value) {
  const frame = Buffer.alloc(6)
  frame.writeInt32BE(id, 1); frame.writeInt8(value, 5)
  return frame
}

test('both proven vanilla owners retain separate signed wing snapshots; remapped same-socket identity only', () => {
  const s = snapshot()
  s.entries.set(cow, 64000)
  const { observer: a, entityTypes: registry, session } = setup(s)
  const other = setup()
  const emit = (n, type, u) => a.observeWorld('spawn_entity', wireSpawn(registry, n, type, u))
  emit(70, cow, uuid(1)); emit(71, pig, uuid(2))
  assert.equal(a.readWing(70), undefined)
  assert.equal(a.receive(wing(70, -128)), 'observed-wing-fields')
  assert.equal(a.receive(wing(71, 127)), 'observed-wing-fields')
  const first = a.readWing(70); const second = a.readWing(71)
  assert.ok(Object.isFrozen(first)); assert.equal(first.level, second.level)
  assert.deepEqual([first.typeName, first.entityId, first.uuid, first.wingType], [cow, 70, uuid(1), -128])
  assert.deepEqual([second.typeName, second.entityId, second.uuid, second.wingType], [pig, 71, uuid(2), 127])
  assert.throws(() => start(login, { session, entityTypes: registry }), /unused/)
  assert.throws(() => start(login, { session: {}, entityTypes: registry }), /connection/)
  assert.throws(() => other.observer.receive(wing(70, 127)), /unproven/)
  emit(72, 'aether:moa', uuid(3)); emit(73, 'minecraft:cow', uuid(4))
  for (const n of [72, 73]) {
    assert.equal(a.receive(wing(n, 127)), 'witnessed-non-holder')
    assert.equal(a.readWing(n), undefined)
  }
  assert.equal(a.readWing(70), first)
  assert.equal(a.receive(wing(70, 0)), 'observed-wing-fields')
  assert.equal(a.readWing(70).wingType, 0)
  assert.equal(first.wingType, -128)
  a.close(); other.observer.close()
})

test('compact negotiated-catalog lookup does not require reference-equal index rows', () => {
  const { installPw2LiveTailCatalog } = require('../pw2-live-fluid-catalogs')
  const catalog = installPw2LiveTailCatalog('minecraft:entity_type', snapshot())
  const session = {}
  const entityTypes = bindCompact(session, catalog)
  assert.equal(entityTypes.getById, catalog.getById) // no per-receiver duplicate map
  const byName = entityTypes.getByName(pig)
  assert.notEqual(entityTypes.getById(byName.id), byName)
  const a = start(login, { session, entityTypes })
  a.observeWorld('spawn_entity', wireSpawn(entityTypes, 33, pig, uuid(5)))
  assert.equal(a.receive(wing(33, 6)), 'observed-wing-fields')
  assert.deepEqual([a.readWing(33).uuid, a.readWing(33).wingType], [uuid(5), 6])
  a.close()
})

test('proven wing state does not survive ID reuse, fresh exact UUID, level epoch, collection, unknown mutation or teardown', () => {
  const { observer: a, entityTypes: r } = setup()
  const target = () => a.observeWorld('spawn_entity', wireSpawn(r, 80, cow, uuid(8)))
  target(); a.receive(wing(80, 1))
  const first = a.readWing(80)
  a.observeWorld('entity_destroy', { entityIds: [80] })
  assert.equal(a.readWing(80), undefined)
  assert.throws(() => a.receive(wing(80, 0)), /unproven/)
  target() // same numeric ID and even same UUID: new spawn object, no copied state
  assert.equal(a.readWing(80), undefined)
  a.receive(wing(80, -10))
  a.observeWorld('spawn_entity', wireSpawn(r, 80, pig, uuid(9)))
  assert.equal(a.readWing(80), undefined)
  a.receive(wing(80, 2))
  assert.equal(a.readWing(80).uuid, uuid(9))
  a.observeWorld('collect', { collectedEntityId: 80 })
  assert.throws(() => a.receive(wing(80, 1)), /unproven/)
  a.observeWorld('respawn', { worldName: login.worldName })
  target(); a.receive(wing(80, 30))
  assert.notEqual(a.readWing(80).level, first.level)
  a.observeWorld('custom_payload', { channel: 'example:opaque', data: Buffer.alloc(1) })
  assert.equal(a.readWing(80), undefined)
  target(); a.receive(wing(80, 3))
  a.observeWorld('unload_chunk', { chunkX: 0, chunkZ: 0 })
  assert.throws(() => a.receive(wing(80, 1)), /unproven/)
  a.close()
  assert.throws(() => a.readWing(80), /closed/)
})

test('wrong spawn fields, an unbound type registry and conflicting UUID never assert ownership', () => {
  const w = setup()
  const f = wireSpawn(w.entityTypes, 1, cow, uuid(1))
  // The same numbers given to an unbound witness cannot create a holder.
  const detached = start(login)
  detached.observeWorld('spawn_entity', { ...f, name: cow, wingCapability: true })
  assert.throws(() => detached.receive(wing(1, 2)), /unproven/)
  detached.close()
  for (const change of [{ objectData: 1 }, { headPitch: 128 }, { velocity: { x: 31201, y: 0, z: 0 } }, { objectUUID: null }, { type: 800000 }]) {
    const { observer } = setup()
    assert.throws(() => observer.observeWorld('spawn_entity', { ...f, ...change }))
    assert.throws(() => observer.readWing(1), /closed/)
  }
  w.observer.observeWorld('spawn_entity', f)
  assert.throws(() => w.observer.observeWorld('spawn_entity', { ...f, entityId: 2 }), /ambiguous UUID/)
  assert.throws(() => w.observer.readWing(1), /closed/)
})

const nativeDir = process.env.OMNI_PW2_LAC_HOLDERS_DIR
test('real same-boot AddEntity bodies drive the two original wing payloads through the positive receiver', { skip: !nativeDir }, () => {
  const { readSnapshot } = require('../fml3')
  const { Reader } = require('../codecs')
  const { installPw2LiveTailCatalog } = require('../pw2-live-fluid-catalogs')
  const addr = new Reader(readFileSync(join(nativeDir, 'forge-registry-28.bin')))
  assert.equal(addr.count(255), 3)
  const typeName = addr.resource()
  assert.equal(typeName, 'minecraft:entity_type')
  assert.equal(addr.bool(), true)
  const received = readSnapshot(addr); addr.finish()
  const independent = snapshot(readFileSync(join(nativeDir, 'pw2-entity-type-authority.tsv'), 'utf8'))
  assert.deepEqual(received.entries, independent.entries)
  const compact = installPw2LiveTailCatalog(typeName, received)
  const session = {}; const entityTypes = bindCompact(session, compact)
  const observer = start(login, { session, entityTypes })
  const rows = readFileSync(join(nativeDir, 'lost-aether-holders.tsv'), 'utf8').trimEnd().split('\n').slice(1).map(s => s.split('\t'))
  assert.deepEqual(rows.map(x => x[0]), [cow, pig, 'aether:moa', 'minecraft:cow'])
  for (const [name, reg, , hasCap, owner, kind, , id, hex] of rows) {
    assert.equal(kind, 'net.minecraft.network.protocol.game.ClientboundAddEntityPacket')
    const bytes = Buffer.from(hex, 'hex')
    const { data: fields, metadata } = deserializer.proto.parsePacketBuffer('packet_spawn_entity', bytes)
    assert.equal(metadata.size, bytes.length)
    assert.equal(fields.entityId, +id); assert.equal(fields.type, +reg)
    assert.equal(entityTypes.getById(fields.type)?.name, name)
    assert.equal(entityTypes.getByName(name)?.id, fields.type)
    assert.equal(owner, hasCap)
    observer.observeWorld('spawn_entity', fields)
    assert.equal(observer.readWing(+id), undefined)
  }
  const owned = []
  for (const [name, , , hasCap, , , original, id] of rows) {
    if (original === '-') {
      assert.equal(hasCap, 'false')
      assert.equal(observer.receive(wing(+id, -1)), 'witnessed-non-holder') // negative control, not a native emission
    } else {
      assert.equal(hasCap, 'true')
      assert.equal(observer.receive(Buffer.from(original, 'hex')), 'observed-wing-fields')
      owned.push([name, +id, Buffer.from(original, 'hex').readInt8(5)])
    }
  }
  for (const [name, id, expected] of owned) {
    const state = observer.readWing(id)
    assert.equal(state.wingType, expected); assert.equal(state.typeName, name)
  }
  assert.equal(owned.length, 2)
  observer.close()
})
