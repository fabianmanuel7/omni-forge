'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { buildPolicy, checkStatus } = require('./policy')
const { attachFml3 } = require('./fml3')
const { Reader, integer, list, mapPairs, str, wrap } = require('./codecs')
const { createPw2TaCzEntityMappingSession } = require('./addons/pw2-tacz-entity-sync')
const { createPw2TaczTweaksEarlyLogin } = require('./addons/pw2-tacz-tweaks')
const stock = require('../evidence/fixtures/pw2-stock-early-login.json')

const mapping = 'tacz:handshake'
const settings = 'tacztweaks:handshake'
const handshake = 'fml:handshake'
const wrapper = 'fml:loginwrapper'
const declarations = Object.freeze({ [mapping]: '1.0.14', [settings]: '2.15' })
const factories = Object.freeze({
  [mapping]: createPw2TaCzEntityMappingSession,
  [settings]: createPw2TaczTweaksEarlyLogin
})
const entries = [...Object.entries(declarations), [handshake, 'FML3']]
const status = (channels = entries) => ({
  version: { protocol: 763 },
  forgeData: {
    fmlNetworkVersion: 3, mods: [],
    channels: channels.map(([name, version, required = false]) => ({ name, version, required }))
  }
})
const makePolicy = () => buildPolicy({ loginOnly: declarations }, { loginOnly: factories })

function lab (options) {
  const policy = makePolicy()
  const inventory = checkStatus(status(), policy, {})
  const client = new EventEmitter()
  const writes = []
  const errors = []
  client.write = (event, packet) => writes.push({ event, ...packet })
  function onLoginPluginRequest () { assert.fail('No null or empty fallback response') }
  client.on('login_plugin_request', onLoginPluginRequest)
  const fml = attachFml3(client, { inventory, policy, onFailure: error => errors.push(error), report () {}, ...options })
  const query = (channel, bytes, messageId, outer = wrapper) => {
    client.emit('login_plugin_request', { channel: outer, messageId, data: wrap(channel, bytes) })
  }
  const stockQueries = () => {
    query(mapping, Buffer.from(stock.mappingHex, 'hex'), 13)
    query(settings, Buffer.from(stock.tweaksHex, 'hex'), 14)
  }
  const modList = (remote = entries) => {
    query(handshake, Buffer.concat([integer(1), list([], str), mapPairs(remote), Buffer.alloc(2)]), 15)
  }
  return { policy, client, fml, writes, errors, query, stockQueries, modList }
}

function reply (write, messageId, expectedChannel) {
  assert.equal(write.event, 'login_plugin_response')
  assert.equal(write.messageId, messageId)
  const wrapped = new Reader(write.data)
  assert.equal(wrapped.resource(), expectedChannel)
  const body = wrapped.bytes()
  wrapped.finish()
  return body
}

test('explicit exact login-only factories satisfy STATUS and advertise only after real early frames', () => {
  const f = lab()
  assert.equal(f.policy.channels.has(mapping), false)
  assert.equal(f.policy.channels.has(settings), false)
  assert.equal(f.policy.loginOnly.get(mapping).getState(), undefined)
  assert.equal(f.policy.loginOnly.get(settings).getState(), undefined)
  const originalWrite = f.client.write
  f.client.write = (event, packet) => {
    if (packet.messageId === 13) assert.equal(f.policy.loginOnly.get(mapping).getState().size, 9)
    originalWrite(event, packet)
  }
  f.stockQueries()
  assert.deepEqual(f.errors, [])
  assert.equal(f.writes.length, 1)
  assert.equal(reply(f.writes[0], 13, mapping).toString('hex'), stock.ackHex)
  assert.equal(f.policy.loginOnly.get(mapping).getState().lookup(8).type, 'int')
  const applied = f.policy.loginOnly.get(settings).getState()
  assert.ok(Object.isFrozen(applied))
  assert.equal(applied['modifiers.damage.multiplier'], 1)
  assert.throws(() => f.fml.validatePlayStart(), { code: 'INVALID_FML_SEQUENCE' })

  f.modList()
  assert.deepEqual(f.errors, [])
  assert.equal(f.writes.length, 2)
  const r = new Reader(reply(f.writes[1], 15, handshake))
  assert.equal(r.byte(), 2)
  assert.deepEqual(r.list(p => p.string()), [])
  assert.deepEqual(r.list(p => [p.resource(), p.string()]), entries)
  assert.equal(r.byte(), 0)
  r.finish()
  f.fml.validatePlayStart()

  const independent = makePolicy()
  assert.equal(independent.loginOnly.get(mapping).getState(), undefined)
  assert.equal(independent.loginOnly.get(settings).getState(), undefined)
})

test('default, disabled, spoofed or overlapping login-only roles stay fail-closed', () => {
  assert.equal(buildPolicy().loginOnly, undefined)
  assert.throws(() => checkStatus(status(), buildPolicy(), {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
  assert.throws(() => buildPolicy({ loginOnly: declarations }), { code: 'HANDLER_MISSING' })
  assert.throws(() => buildPolicy({ loginOnly: { [mapping]: '1.0.13' } }, { loginOnly: factories }), { code: 'PROFILE_INVALID' })
  assert.throws(() => buildPolicy({ loginOnly: { 'framework:login': '2' } }, { loginOnly: factories }), { code: 'PROFILE_INVALID' })
  assert.throws(() => buildPolicy({ loginOnly: { 'backpacked:play': '2' } }, { loginOnly: factories }), { code: 'PROFILE_INVALID' })
  assert.throws(() => buildPolicy({ loginOnly: [declarations] }, { loginOnly: factories }), { code: 'PROFILE_INVALID' })
  assert.throws(() => buildPolicy({ loginOnly: declarations }, { loginOnly: Object.create(factories) }), { code: 'HANDLER_MISSING' })

  for (const fake of [() => createPw2TaCzEntityMappingSession(), createPw2TaCzEntityMappingSession().handler]) {
    assert.throws(() => buildPolicy({ loginOnly: declarations }, { loginOnly: { ...factories, [mapping]: fake } }),
      { code: 'HANDLER_MISSING' })
  }
  const fake = { version: '1.0.14', maxBytes: 400, reply: 'wrapped', maxReplyBytes: 1, messages: 1,
    decode () {}, login () {}, play () {} }
  for (const role of ['channels', 'earlyLogin', 'postLogin']) {
    assert.throws(() => buildPolicy({ loginOnly: declarations, [role]: { [mapping]: '1.0.14' } },
      { loginOnly: factories, [role]: { [mapping]: fake } }), { code: 'PROFILE_INVALID' })
  }
})

test('STATUS and ModList must confirm both exact versions before advertisement', () => {
  for (const channels of [entries.slice(1), [[mapping, '1.0.13'], ...entries.slice(1)]]) {
    assert.throws(() => checkStatus(status(channels), makePolicy(), {}), { code: 'EARLY_LOGIN_STATUS_MISMATCH' })
    const f = lab()
    f.stockQueries()
    f.modList(channels)
    assert.equal(f.errors[0].code, 'NEGOTIATION_INVENTORY_CHANGED')
    assert.equal(f.writes.length, 1, 'Only the previously valid mapping ACK may be emitted')
  }
  const f = lab()
  f.query(mapping, Buffer.from(stock.mappingHex, 'hex'), 13)
  f.modList()
  assert.equal(f.errors[0].code, 'INVALID_EARLY_LOGIN_SEQUENCE')
  assert.equal(f.writes.length, 1)
})

test('malformed mapping and settings have no side effects for that role or ACK', () => {
  for (const [name, input] of [[mapping, stock.mappingHex], [settings, stock.tweaksHex]]) {
    const bad = Buffer.from(input, 'hex')
    bad[0] = 255
    const f = lab()
    f.query(name, bad, 13)
    assert.equal(f.errors[0].code, 'FML_MESSAGE_REJECTED')
    assert.equal(f.policy.loginOnly.get(name).getState(), undefined)
    assert.deepEqual(f.writes, [])
    f.modList()
    assert.deepEqual(f.writes, [])
  }
})

test('audited labels cannot dispatch via raw login, raw PLAY or normal PLAY routes', () => {
  for (const channel of [mapping, settings]) {
    const raw = lab({
      localLoginExtensions: new Map([[channel, () => assert.fail('Unexpected raw login handler')]]),
      localPlayObservers: new Map([[channel, () => assert.fail('Unexpected raw PLAY handler')]])
    })
    raw.stockQueries()
    raw.modList()
    raw.query(channel, Buffer.from([42]), 110, channel)
    assert.equal(raw.errors[0].code, 'UNKNOWN_LOGIN_CHANNEL')
    assert.equal(raw.writes.length, 2)

    const play = lab({ localPlayObservers: new Map([[channel, () => assert.fail('Unexpected raw PLAY handler')]]) })
    play.stockQueries()
    play.modList()
    play.fml.validatePlayStart()
    play.client.emit('minecraft:register', [channel])
    play.client.emit('custom_payload', { channel, data: Buffer.from([42]) })
    assert.equal(play.errors[0].code, 'UNSUPPORTED_PLAY_CHANNEL')
    assert.equal(play.writes.length, 2)
  }
})

test('Tweaks rejects a BOM in a config ResourceLocation before installing the snapshot', () => {
  const valid = Buffer.from(stock.tweaksHex, 'hex')
  // Preserved stock layout: discriminator, int32 body length, four bools,
  // one resource-count, then the first resource length and its wire text.
  const lengthOffset = 10
  assert.equal(valid[lengthOffset], 9)
  const bad = Buffer.concat([
    valid.subarray(0, lengthOffset),
    Buffer.from([valid[lengthOffset] + 3, 0xef, 0xbb, 0xbf]),
    valid.subarray(lengthOffset + 1)
  ])
  bad.writeInt32BE(bad.length - 5, 1)
  const f = lab()
  f.query(settings, bad, 14)
  assert.equal(f.errors[0].code, 'FML_MESSAGE_REJECTED')
  assert.equal(f.policy.loginOnly.get(settings).getState(), undefined)
  assert.deepEqual(f.writes, [])
})

test('forged public map and copied policy cannot create an audited capability', () => {
  const fake = { version: '1.0.14', getState: () => ({}) }
  const p = buildPolicy()
  p.loginOnly = new Map([[mapping, fake]])
  p.channels.set(mapping, { version: fake.version, play () {} })
  assert.throws(() => checkStatus(status([[mapping, fake.version]]), p, {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
  assert.throws(() => checkStatus(status(), { ...makePolicy() }, {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })

  const f = lab()
  // The service routes to the genuine private decoder even if someone
  // mutates a public diagnostics lane or replaces the read-only view.
  const view = f.policy.loginOnly
  assert.ok(Object.isFrozen(view))
  assert.equal(view.get(mapping).decode, undefined)
  f.policy.loginOnly = new Map([[mapping, fake]])
  f.policy.earlyLogin.set(mapping, { ...fake, decode () { assert.fail('Public decoder must not override genuine role') } })
  f.stockQueries()
  f.modList()
  assert.deepEqual(f.errors, [])
  assert.equal(view.get(mapping).getState().size, 9)
  assert.equal(reply(f.writes[0], 13, mapping).toString('hex'), stock.ackHex)
})
