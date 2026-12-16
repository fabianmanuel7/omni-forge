'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { integer, str } = require('../codecs')
const { installPw2LiveTailCatalog } = require('../pw2-live-fluid-catalogs')
const { installPw2LiveMenuTypes } = require('../pw2-live-small-registries')
const { CART } = require('../pw2-live-world-entities-authority')
const { createForgeProjection } = require('./pw2-passive-forge')

const fixture = file => readFileSync(join(__dirname, '../../evidence/fixtures', file), 'ascii').trimEnd().split('\n')
const menuNames = fixture('pw2-menu-names.txt')
const types = readFileSync(join(__dirname, '../pw2-live-world-entities-authority.tsv'), 'ascii').trimEnd().split('\n').slice(1)
  .map(line => line.split('\t'))
const snapshot = rows => ({ entries: new Map(rows), aliases: new Map(), overrides: new Map(), blocked: [] })
const first = 'minecraft:generic_9x1'
const second = 'twilightforest:uncrafting'
function session (shift = 0) {
  const client = { state: 'play', version: '1.20.1', omniLoopbackDiagnostic: true,
    socket: { destroyed: false }, write () { assert.fail('passive observer must not send') } }
  const entities = installPw2LiveTailCatalog('minecraft:entity_type', snapshot(types.map(([name, id]) => [name, Number(id) + shift])))
  const menus = installPw2LiveMenuTypes(snapshot(menuNames.map((name, i) => [name,
    name === first ? (shift ? 300 : 17) : name === second ? (shift ? 17 : 300) : 500 + i])))
  const context = { getEntities: () => entities, getMenus: () => menus, ready: () => true }
  const projection = createForgeProjection()
  const read = frame => projection.read(frame, client, context)
  return { client, projection, read, context, entities, menus }
}
const body = Buffer.alloc(53)
body.writeInt32BE(0x123456)
body.fill(0x7a, 4, 20)
body.writeDoubleBE(64.125, 28)
const spawn = (typeId, data = Buffer.alloc(0), fields = body) =>
  Buffer.concat([integer(0), integer(typeId), fields, integer(data.length), data])
const open = (id, title = '{"text":"PW2"}') => Buffer.concat([integer(1), integer(id), integer(1), str(title), integer(0)])
const cart = spawn(259)

test('Forge spawns use this connection’s compact PW2 tables, not vanilla IDs; no private payload is retained in events', () => {
  const a = session()
  const b = session(10000)
  for (const [name, id] of types) {
    const extra = name === CART ? Buffer.alloc(0) : Buffer.from('private')
    const event = a.read(spawn(Number(id), extra))
    assert.deepEqual(event, { kind: 'spawn', type: name, typeId: Number(id), extraBytes: extra.length })
    assert.ok(Object.isFrozen(event))
  }
  assert.equal(b.read(spawn(10259)).type, CART)
  assert.throws(() => b.read(cart), /entity type/)
  assert.equal(a.read(cart).type, CART)
  const huge = spawn(615, Buffer.alloc(65536))
  assert.equal(a.read(huge).extraBytes, 65536)
  a.projection.close()
  a.projection.close()
  assert.throws(() => a.read(cart), /session/)
})

test('the original Java OpenContainer bytes and remapped views preserve type, not title data or window state', () => {
  const a = session()
  const b = session(10000)
  const rows = fixture('pw2-forge-open-container-vectors.txt')
  let checked = 0
  for (const line of rows) {
    const [, typeId, , size, , , , hex] = line.split(' ')
    if (hex === '-') continue
    const frame = Buffer.from(hex, 'hex')
    const expected = Number(typeId) === 17 ? first : second
    assert.deepEqual(a.read(frame), {
      kind: 'open', type: expected, typeId: Number(typeId),
      titleKind: expected === first ? 'text' : 'translate', extraBytes: Number(size)
    })
    assert.equal(b.read(frame).type, expected === first ? second : first)
    checked++
  }
  assert.equal(checked, 2)
  for (const name of menuNames) assert.equal(a.read(open(a.menus.getByName(name).id)).type, name)
  assert.equal(a.read(cart).type, CART)
})

test('invalid Forge framing, nonfinite positions, motion, title injection and unverified mappings poison only their projection', () => {
  const nonfinite = Buffer.from(body)
  nonfinite.writeDoubleBE(NaN, 20)
  const excessive = Buffer.from(body)
  excessive.writeInt16BE(31201, 47)
  for (const frame of [null, new Uint8Array(cart), Buffer.alloc(0), Buffer.of(2), Buffer.of(0x81, 0),
    spawn(999999), spawn(259, Buffer.of(0)), spawn(615, Buffer.alloc(65537)),
    spawn(615, Buffer.alloc(0), nonfinite), spawn(615, Buffer.alloc(0), excessive),
    cart.subarray(0, -1), Buffer.concat([cart, Buffer.of(1)]),
    open(2000), open(17, '{"text":"x","clickEvent":{}}'), Buffer.concat([open(17), Buffer.of(2)])]) {
    const { read } = session()
    assert.throws(() => read(frame))
    assert.throws(() => read(cart), /session/)
  }
})

test('PLAY, owner, registry identity, one-shot ownership and closure are enforced even across reconnects', () => {
  for (const mutate of [
    s => { s.client.version = '1.20.2' },
    s => { s.client.state = 'login' },
    s => { s.client.omniLoopbackDiagnostic = false },
    s => { s.client.ended = true },
    s => { s.client.socket.destroyed = true },
    s => { s.context.ready = () => false },
    s => { s.context.getEntities = () => Object.freeze({ ...s.entities }) },
    s => { s.context.getMenus = () => undefined },
    s => { s.context.getMenus = () => Object.freeze({ ...s.menus, getById: () => undefined }) }
  ]) {
    const s = session()
    mutate(s)
    assert.throws(() => s.read(open(17)))
  }
  const a = session()
  a.read(cart)
  const b = session()
  assert.throws(() => a.projection.read(cart, b.client, a.context), /changed authority/)
  assert.throws(() => b.projection.read(cart, b.client, a.context), /reused connection/)
  const c = session()
  c.read(cart)
  c.context.getMenus = b.context.getMenus
  assert.throws(() => c.read(open(17)), /changed authority/)
  const d = session()
  d.read(cart)
  d.client.socket = {}
  assert.throws(() => d.read(cart), /changed authority/)
  assert.equal(session().read(cart).type, CART)
})

test('physical 763 custom payloads dispatch only through the bound passive raw observer, without a channel claim or reply', () => {
  const { EventEmitter } = require('node:events')
  const { createSerializer, createDeserializer } = require('minecraft-protocol/src/transforms/serializer')
  const { createPassiveProfile, bindPassiveSuite } = require('../pw2-passive-profile')
  const { buildPolicy } = require('../policy')
  const suite = createPassiveProfile()
  const policy = buildPolicy(suite.profile, suite.handlers)
  const { client, context } = session()
  const peer = Object.assign(new EventEmitter(), client)
  let ready = false
  bindPassiveSuite(policy, peer, { ...context, ready: () => ready, shadows: n => suite.localPlayObservers.has(n) })
  assert.equal(policy.channels.has('fml:play'), false)
  const enc = createSerializer({ isServer: true, state: 'play', version: '1.20.1' })
  const dec = createDeserializer({ isServer: false, state: 'play', version: '1.20.1' })
  const reports = []
  function receive (body, src = peer) {
    const bytes = enc.createPacketBuffer({ name: 'custom_payload', params: { channel: 'fml:play', data: body } })
    const { channel, data } = dec.parsePacketBuffer(bytes).data.params
    return suite.localPlayObservers.get(channel)(data, src, (kind, row) => reports.push([kind, row]))
  }
  assert.throws(() => receive(cart))
  ready = true
  assert.throws(() => receive(cart, client))
  assert.equal(receive(cart), undefined)
  assert.equal(receive(open(17)), undefined)
  assert.equal(receive(cart), undefined)
  assert.deepEqual(suite.snapshot(), { 'fml:play/spawn': 2, 'fml:play/open': 1 })
  assert.deepEqual(reports, [['pw2_forge_event', { kind: 'spawn' }], ['pw2_forge_event', { kind: 'open' }]])
  peer.emit('end')
  assert.throws(() => receive(cart))
})
