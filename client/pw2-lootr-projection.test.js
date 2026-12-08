'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const mc = require('minecraft-protocol')
const { integer } = require('./codecs')
const { installPw2WorldEntityTypes: install, CART } = require('./pw2-live-world-entities-authority')
const { startPw2LootrProjection: start } = require('./pw2-lootr-projection')
const { CHANNEL } = require('./addons/lootr')
const { readPw2ForgeSpawnEnvelope } = require('./pw2-live-world-entities')

const opts = { state: 'play', version: '1.20.1' }
const enc = mc.createSerializer({ ...opts, isServer: true })
const dec = mc.createDeserializer({ ...opts, isServer: false })
const login = { entityId: 7, worldName: 'minecraft:overworld' } // detached test context, not a login
const uid = '90000000-0000-4000-8000-000000000042'
const uid2 = uid.replace(/42$/, '43')
function owner (file = path.join(__dirname, 'pw2-live-world-entities-authority.tsv')) {
  const [header, ...rows] = fs.readFileSync(file, 'ascii').trimEnd().split('\n')
  assert.equal(header, 'name\tid')
  assert.equal(rows.length, 1216)
  const entries = new Map(rows.map(line => {
    const cells = line.split('\t')
    assert.equal(cells.length, 2)
    assert.match(cells[1], /^(0|[1-9]\d*)$/)
    return [cells[0], Number(cells[1])]
  }))
  const session = {}
  const entityTypes = install(session, { entries, aliases: new Map(), overrides: new Map(), blocked: [] })
  return { session, entityTypes }
}
function read (name, buf) {
  const out = dec.parsePacketBuffer(buf)
  assert.equal(out.metadata.size, buf.length)
  assert.equal(out.data.name, name)
  return out.data.params
}
function emit (w, name, params) {
  return w.observe(name, read(name, enc.createPacketBuffer({ name, params })))
}
function channel (w, ch, data) { return emit(w, 'custom_payload', { channel: ch, data }) }
function msg (w, kind, id) {
  const buf = Buffer.alloc(5)
  buf[0] = kind
  buf.writeInt32BE(id, 1)
  return channel(w, CHANNEL, buf)
}
function spawn (w, type, id, uuid) {
  const b = Buffer.alloc(53)
  b.writeInt32BE(id)
  Buffer.from(uuid.replaceAll('-', ''), 'hex').copy(b, 4)
  channel(w, 'fml:play', Buffer.concat([integer(0), integer(type), b, Buffer.of(0)]))
}
function respawn (w) {
  emit(w, 'respawn', { dimension: login.worldName, worldName: login.worldName, hashedSeed: [0, 0], gamemode: 0,
    previousGamemode: 0, isDebug: false, isFlat: false, copyMetadata: false, portalCooldown: 0 })
}

test('target is a current positive cart, not a wire ID: remove, replacement, UUID reuse and epoch', () => {
  const o = owner()
  const w = start(login, o)
  const type = o.entityTypes.getByName(CART).id
  spawn(w, type, 42, uid)
  const original = w.level
  assert.deepEqual(w.cart(42), { level: original, entityId: 42, uuid: uid, opened: false })
  assert.deepEqual(msg(w, 0, 42), { kind: 'cart-opened-state', level: original, entityId: 42, uuid: uid, opened: true })
  assert.equal(msg(w, 1, 42).opened, false)
  msg(w, 0, 42)
  emit(w, 'entity_destroy', { entityIds: [42] })
  assert.equal(w.cart(42), undefined)
  spawn(w, type, 42, uid2)
  assert.equal(w.cart(42).opened, false)
  assert.equal(msg(w, 0, 42).uuid, uid2)
  spawn(w, type, 42, uid2) // even same network ID + UUID is a new factory call
  assert.equal(w.cart(42).opened, false)
  respawn(w)
  assert.notEqual(w.level, original)
  assert.equal(w.cart(42), undefined)
  spawn(w, type, 42, uid)
  assert.equal(w.cart(42).opened, false)
  w.close()
  assert.throws(() => w.cart(42), /closed/)
  assert.throws(() => msg(w, 0, 42), /closed/)
  assert.throws(() => start(login, o), /unused/)
})

test('known noncart, removed and unknown are distinct; unknown payload invalidates prior evidence', () => {
  const a = owner()
  const type = a.entityTypes.getByName(CART).id
  const w = start(login, a)
  const orb = { x: 1.25, y: 64, z: -1, count: 5, entityId: 42 }
  emit(w, 'spawn_entity_experience_orb', orb)
  assert.equal(msg(w, 0, 42).targetKind, 'experience-orb')
  assert.equal(msg(w, 0, login.entityId).targetKind, 'local')
  assert.equal(w.cart(42), undefined)
  emit(w, 'entity_destroy', { entityIds: [42] })
  assert.throws(() => msg(w, 1, 42), /unproven/)
  assert.equal(w.level, null)
  const w2 = start(login, owner())
  spawn(w2, type, 42, uid)
  channel(w2, 'example:opaque', Buffer.of(33))
  assert.equal(w2.cart(42), undefined)
  assert.throws(() => msg(w2, 0, 42), /unproven/)
  const w3 = start(login, owner())
  assert.throws(() => msg(w3, 0, -42), /entity ID/)
})

test('each original section request is returned, not rendered, and needs a current local player', () => {
  const w = start(login, owner())
  const model = Buffer.from('02ffffecc000351fec', 'hex')
  const section = { x: -5, y: -2, z: 53 }
  for (let i = 0; i < 2; i++) {
    const r = channel(w, CHANNEL, model)
    assert.equal(r.kind, 'section-dirty-request')
    assert.equal(r.level, w.level)
    assert.deepEqual(r.section, section)
    assert.ok(Object.isFrozen(r) && Object.isFrozen(r.pos) && Object.isFrozen(r.section))
  }
  emit(w, 'unload_chunk', { chunkX: 0, chunkZ: 0 }) // inherited conservative world witness loses local certainty
  assert.throws(() => channel(w, CHANNEL, model), /unproven/)
  assert.equal(w.level, null)
})

test('cannot borrow/copy an authority; invalid/trailing frames revoke all observations', () => {
  const a = owner()
  for (const o of [undefined, { session: a.session }, { ...a, entityTypes: { ...a.entityTypes } }, { ...a, session: {} }]) {
    assert.throws(() => start(login, o), /authority|connection/)
  }
  for (const b of [Buffer.of(3), Buffer.from('000000000100', 'hex'), Buffer.alloc(10), Buffer.of(0x80, 0)]) {
    const w = start(login, owner()); assert.throws(() => channel(w, CHANNEL, b)); assert.equal(w.level, null)
  }
})

const native = process.env.OMNI_PW2_LOOTR_NATIVE_DIR
test('native original Forge spawn → open → close → negative/boundary model → vanilla remove; reuse on same boot', { skip: !native }, () => {
  const o = owner(path.join(native, 'pw2-entity-type-authority.tsv'))
  const type = o.entityTypes.getByName(CART).id
  const [header, ...lines] = fs.readFileSync(path.join(native, 'lootr-cart-native.tsv'), 'ascii').trimEnd().split('\n')
  assert.equal(header, 'event\tchannel\tid\tuuid\ttype\thex')
  assert.equal(lines.length, 10)
  const rows = lines.map(line => {
    const cols = line.split('\t'); assert.equal(cols.length, 6)
    const [event, ch, id, uuid, typeId, hex] = cols
    assert.match(id, /^(0|[1-9]\d*)$/)
    assert.match(uuid, /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/)
    assert.equal(typeId, String(type))
    assert.match(hex, /^(?:[0-9a-f]{2})+$/)
    return { event, ch, id: Number(id), uuid, bytes: Buffer.from(hex, 'hex') }
  })
  const id = rows[0].id
  const w = start({ ...login, entityId: id === 7 ? 8 : 7 }, o)
  const expectations = [
    { pos: { x: -16, y: -1, z: -17 }, section: { x: -1, y: -1, z: -2 } },
    { pos: { x: 15, y: 16, z: 31 }, section: { x: 0, y: 1, z: 1 } }
  ]
  for (let i = 0; i < 2; i++) {
    const [s, open, close, m, remove] = rows.slice(i * 5, i * 5 + 5)
    if (i) assert.notEqual(s.uuid, rows[0].uuid)
    for (const r of [s, open, close, m, remove]) { assert.equal(r.id, id); assert.equal(r.uuid, s.uuid) }
    assert.deepEqual([s.event, open.event, close.event, m.event, remove.event], ['spawn', 'open', 'close', 'model', 'remove'])
    assert.deepEqual([s.ch, open.ch, close.ch, m.ch, remove.ch], ['fml:play', CHANNEL, CHANNEL, CHANNEL, 'minecraft:remove_entities'])
    assert.deepEqual(readPw2ForgeSpawnEnvelope(s.bytes), { entityId: id, objectUUID: s.uuid, typeId: type, extraBytes: 0 })
    channel(w, s.ch, s.bytes)
    assert.equal(w.cart(id).opened, false)
    assert.deepEqual(channel(w, open.ch, open.bytes), { kind: 'cart-opened-state', level: w.level, entityId: id, uuid: s.uuid, opened: true })
    assert.equal(channel(w, close.ch, close.bytes).opened, false)
    const model = channel(w, m.ch, m.bytes)
    assert.deepEqual({ pos: model.pos, section: model.section }, expectations[i])
    // Take only the 763 packet discriminator from minecraft-protocol; decode original body bytes unchanged.
    const empty = enc.createPacketBuffer({ name: 'entity_destroy', params: { entityIds: [] } })
    assert.equal(empty.at(-1), 0)
    const p = read('entity_destroy', Buffer.concat([empty.subarray(0, -1), remove.bytes]))
    assert.deepEqual(p.entityIds, [id]); w.observe('entity_destroy', p)
    assert.equal(w.cart(id), undefined)
  }
  w.close()
})
