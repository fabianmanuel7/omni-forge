'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { integer, str } = require('../codecs')
const { MAPPING_BYTES, decodePw2TaCzEntityMapping, createPw2TaCzEntityMappingSession } = require('./pw2-tacz-entity-sync')

const ENTITY_CLASS = 'minecraft:living_entity'
const entries = [
  ['tacz:shoot_cool_down', 'long'],
  ['tacz:melee_cool_down', 'long'],
  ['tacz:reload_state', 'reload_state'],
  ['tacz:aiming_progress', 'float'],
  ['tacz:draw_cool_down', 'long'],
  ['tacz:is_aiming', 'boolean'],
  ['tacz:sprint_time', 'float'],
  ['tacz:is_bolting', 'boolean'],
  ['tacz:throwable_using', 'int']
]

function encodeFixture (rows = entries.map(([key], id) => [key, id])) {
  return Buffer.concat([
    Buffer.from([2, 0, 0, 0, rows.length]),
    ...rows.flatMap(([key, id]) => [str(ENTITY_CLASS), str(key), integer(id)])
  ])
}

test('preserves wire numeric IDs independently of row or local registration order', () => {
  const rows = entries.map(([key], i) => [key, (i + 3) % 9]).reverse()
  const input = encodeFixture(rows)
  const result = decodePw2TaCzEntityMapping(input)
  input.fill(255) // no retained reference to packet bytes
  assert.equal(result.entityClass, ENTITY_CLASS)
  assert.equal(result.size, 9)
  for (let i = 0; i < entries.length; i++) {
    const [key, type] = entries[i]
    assert.deepEqual(result.lookup((i + 3) % 9), { key, type })
  }
  assert.equal(result.lookup(-1), undefined)
  assert.equal(result.lookup(9), undefined)
  assert.equal(result.lookup('0'), undefined)
  assert.ok(Object.isFrozen(result.lookup(0)))
})

test('rejects wrong framing, discriminator, counts, classes and keys', () => {
  const valid = encodeFixture()
  const change = (index, value) => {
    const bad = Buffer.from(valid)
    bad[index] = value
    return bad
  }
  assert.equal(valid.length, MAPPING_BYTES)
  assert.throws(() => decodePw2TaCzEntityMapping(new Uint8Array(valid)), /length/)
  assert.throws(() => decodePw2TaCzEntityMapping(valid.subarray(0, -1)), /length/)
  assert.throws(() => decodePw2TaCzEntityMapping(Buffer.concat([valid, Buffer.from([0])])), /length/)
  assert.throws(() => decodePw2TaCzEntityMapping(change(0, 3)), /message/)
  assert.throws(() => decodePw2TaCzEntityMapping(change(1, 255)), /count/)
  assert.throws(() => decodePw2TaCzEntityMapping(change(4, 8)), /count/)
  assert.throws(() => decodePw2TaCzEntityMapping(change(6, 255)), /class/)
  assert.throws(() => decodePw2TaCzEntityMapping(change(6 + ENTITY_CLASS.length + 1, 255)), /key/)
})

test('rejects duplicate or out-of-range remote IDs and repeated locally known keys', () => {
  const rows = () => entries.map(([key], id) => [key, id])
  const duplicateId = rows()
  duplicateId[1][1] = 0
  assert.throws(() => decodePw2TaCzEntityMapping(encodeFixture(duplicateId)), /Duplicate/)
  const outOfRange = rows()
  outOfRange[1][1] = 9
  assert.throws(() => decodePw2TaCzEntityMapping(encodeFixture(outOfRange)), /VarInt value/)
  const duplicateKey = rows()
  duplicateKey[1][0] = duplicateKey[0][0]
  assert.throws(() => decodePw2TaCzEntityMapping(encodeFixture(duplicateKey)), /Duplicate/)
})

test('failed installation does not publish a mapping or allow a stale session reply', () => {
  const first = createPw2TaCzEntityMappingSession()
  const second = createPw2TaCzEntityMappingSession()
  const valid = encodeFixture()
  const malformed = Buffer.from(valid)
  malformed[malformed.length - 1] = 0
  assert.equal(first.getMapping(), undefined)
  assert.throws(() => first.handler.decode(malformed), /Duplicate/)
  assert.equal(first.getMapping(), undefined)
  first.handler.decode(valid)
  const installed = first.getMapping()
  assert.equal(installed.lookup(8).key, 'tacz:throwable_using')
  assert.throws(() => first.handler.decode(valid), /already installed/)
  assert.equal(first.getMapping(), installed)
  assert.equal(second.getMapping(), undefined)
})

// Original Forge world-start serializer output from the isolated lab.
const { mappingHex, ackHex } = require('../../evidence/fixtures/pw2-stock-early-login.json')

test('original Java mapping and ACK encoder agree through the bounded Forge dispatcher', () => {
  const { EventEmitter } = require('node:events')
  const { buildPolicy, checkStatus } = require('../policy')
  const { attachFml3 } = require('../fml3')
  const { Reader, wrap } = require('../codecs')
  const { CHANNEL, VERSION } = require('./pw2-tacz-entity-sync')
  const f = createPw2TaCzEntityMappingSession()
  const policy = buildPolicy({ earlyLogin: { [CHANNEL]: VERSION } }, { earlyLogin: { [CHANNEL]: f.handler } })
  // Protocol fixture marks the channel absent-allowed so this isolated
  // dispatcher exercise never asserts coverage of the real pack's channels.
  const status = {
    version: { protocol: 763 },
    forgeData: { fmlNetworkVersion: 3, mods: [], channels: [{ name: CHANNEL, version: VERSION, required: true }] }
  }
  const inventory = checkStatus(status, policy, {})
  const client = new EventEmitter()
  const out = []
  const errors = []
  client.write = (event, packet) => {
    assert.equal(f.getMapping()?.size, 9, 'the projection must already be installed when the reply is written')
    out.push({ event, packet })
  }
  attachFml3(client, { inventory, policy, onFailure: err => errors.push(err), report () {} })
  client.emit('login_plugin_request', {
    messageId: 21,
    channel: 'fml:loginwrapper',
    data: wrap(CHANNEL, Buffer.from(mappingHex, 'hex'))
  })
  assert.equal(errors.length, 0)
  assert.equal(out.length, 1)
  assert.equal(out[0].event, 'login_plugin_response')
  assert.equal(out[0].packet.messageId, 21)
  const r = new Reader(out[0].packet.data)
  assert.equal(r.resource(), CHANNEL)
  assert.equal(r.bytes().toString('hex'), ackHex)
  r.finish()
  assert.equal(policy.channels.has(CHANNEL), false, 'an early handler must not advertise a play channel')
  for (const [id, [key, type]] of entries.entries()) assert.deepEqual(f.getMapping().lookup(id), { key, type })
})
