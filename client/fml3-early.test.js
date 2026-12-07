'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { buildPolicy, checkStatus } = require('./policy')
const { attachFml3 } = require('./fml3')
const { Reader, wrap, integer, list, str, mapPairs } = require('./codecs')

const WRAPPER = 'fml:loginwrapper'
const HANDSHAKE = 'fml:handshake'
const first = 'test_sync:settings'
const second = 'test_sync:table'
const late = 'test_sync:later'
const body = Buffer.from([2, 0, 3])
const version = 763

const status = (entries, required = true) => ({
  version: { protocol: version },
  forgeData: { fmlNetworkVersion: 3, mods: [], channels: entries.map(([name, v]) => ({ name, version: v, required })) }
})
const query = (client, channel = first, data = body, messageId = 7, outer = WRAPPER) => {
  client.emit('login_plugin_request', { messageId, channel: outer, data: wrap(channel, data) })
}

function fixture ({ entries = [[first, '2'], [second, '4'], [late, '1']], extra = {}, policyOptions = {} } = {}) {
  const writes = []; const errors = []; const states = []; const observed = []
  const client = new EventEmitter()
  const wrapped = { version: '4', maxBytes: 24, reply: 'wrapped', maxReplyBytes: 2, decode (packet) {
    assert.deepEqual(packet, body)
    observed.push('table')
    return Buffer.from([1])
  } }
  const observe = { version: '2', maxBytes: 3, reply: 'none', decode (packet) {
    assert.deepEqual(packet, body)
    observed.push('settings')
  } }
  const later = { version: '1', play () {}, login: () => Buffer.from([12]) }
  const policy = buildPolicy({ earlyLogin: { [first]: '2', [second]: '4' }, channels: { [late]: '1' }, ...policyOptions },
    { earlyLogin: { [first]: observe, [second]: wrapped, ...extra }, channels: { [late]: later } })
  const inventory = checkStatus(status(entries), policy, {})
  function onLoginPluginRequest () { assert.fail('Vanilla fallback must not send a null reply') }
  client.on('login_plugin_request', onLoginPluginRequest)
  client.write = (event, packet) => writes.push({ event, ...packet })
  const fml = attachFml3(client, { inventory, policy, onFailure: err => errors.push(err),
    report: (event, fields) => states.push({ event, ...fields }) })
  const listed = (remote = entries, messageId = 25) => {
    query(client, HANDSHAKE, Buffer.concat([integer(1), list([], str), mapPairs(remote), Buffer.alloc(2)]), messageId)
  }
  return { client, writes, errors, states, observed, listed, fml }
}

const readReply = ({ event, messageId, data }) => {
  assert.equal(event, 'login_plugin_response')
  const r = new Reader(data)
  const channel = r.resource()
  const payload = r.bytes()
  r.finish()
  return { messageId, channel, payload }
}

test('early handlers with genuine and no-reply contracts do not grant play capabilities', () => {
  const f = fixture()
  query(f.client, second, body, 18)
  query(f.client, first, body, 3)
  assert.deepEqual(f.errors, [])
  assert.deepEqual(f.observed, ['table', 'settings'])
  assert.deepEqual(f.writes.map(readReply), [{ messageId: 18, channel: second, payload: Buffer.from([1]) }])
  assert.throws(() => f.fml.validatePlayStart(), { code: 'INVALID_FML_SEQUENCE' })
  f.listed()
  assert.equal(f.errors.length, 0)
  const listReply = readReply(f.writes[1])
  assert.equal(listReply.messageId, 25)
  assert.equal(listReply.channel, HANDSHAKE)
  const r = new Reader(listReply.payload)
  assert.equal(r.byte(), 2)
  assert.deepEqual(r.list(p => p.string()), [])
  assert.deepEqual(r.list(p => [p.resource(), p.string()]), [[late, '1']])
  assert.equal(r.byte(), 0)
  r.finish()
  f.fml.validatePlayStart()
  query(f.client, late, body, 39)
  assert.deepEqual(readReply(f.writes[2]), { messageId: 39, channel: late, payload: Buffer.from([12]) })
  assert.deepEqual(f.states.filter(x => x.event === 'forge_early_login'), [
    { event: 'forge_early_login', channel: second, replied: true, bytes: body.length },
    { event: 'forge_early_login', channel: first, replied: false, bytes: body.length }
  ])
})

test('exact STATUS declaration and trusted implementation are required independently of play', () => {
  const early = { version: '2', maxBytes: 3, reply: 'none', decode () {} }
  const policy = buildPolicy({ earlyLogin: { [first]: '2' } }, { earlyLogin: { [first]: early } })
  assert.throws(() => buildPolicy({ earlyLogin: { [first]: '2' } }), { code: 'HANDLER_MISSING' })
  assert.throws(() => buildPolicy({ earlyLogin: { [WRAPPER]: '2' } }, { earlyLogin: { [WRAPPER]: early } }),
    { code: 'PROFILE_INVALID' })
  assert.throws(() => checkStatus(status([]), policy, {}), { code: 'EARLY_LOGIN_STATUS_MISMATCH' })
  assert.throws(() => checkStatus(status([[first, '3']]), policy, {}), { code: 'EARLY_LOGIN_STATUS_MISMATCH' })
  assert.throws(() => checkStatus(status([[first, '2']], false), policy, {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
})

test('unknown, raw, ordinary-addon, duplicate and late use of early login hooks fail closed', () => {
  for (const [channel, outer] of [['test_sync:unknown', WRAPPER], [late, WRAPPER], [first, first]]) {
    const f = fixture()
    query(f.client, channel, body, 7, outer)
    assert.equal(f.errors[0].code, 'UNKNOWN_LOGIN_CHANNEL')
    assert.deepEqual(f.writes, [])
    assert.deepEqual(f.observed, [])
  }
  for (const [name, id] of [[first, 19], [second, 7]]) {
    const f = fixture()
    query(f.client)
    query(f.client, name, body, id)
    assert.equal(f.errors[0].code, 'INVALID_EARLY_LOGIN_SEQUENCE')
    assert.deepEqual(f.writes, [])
    assert.deepEqual(f.observed, ['settings'])
  }
  const f = fixture()
  query(f.client)
  query(f.client, second, body, 8)
  f.listed()
  query(f.client, first, body, 26)
  assert.equal(f.errors[0].code, 'INVALID_EARLY_LOGIN_SEQUENCE')
  assert.equal(f.writes.length, 2)
  assert.deepEqual(f.observed, ['settings', 'table'])
})

test('truncated, empty, oversized and decoder-rejected frames never receive a reply', () => {
  const f = fixture()
  f.client.emit('login_plugin_request', { messageId: 7, channel: WRAPPER, data: wrap(first, body).subarray(0, -1) })
  assert.equal(f.errors[0].code, 'FML_MESSAGE_REJECTED')
  assert.deepEqual(f.writes, [])
  assert.deepEqual(f.observed, [])
  for (const [bytes, expected] of [[Buffer.alloc(0), 'EARLY_LOGIN_LENGTH'],
    [Buffer.alloc(4), 'EARLY_LOGIN_LENGTH'], [Buffer.from([2, 2, 2]), 'FML_MESSAGE_REJECTED']]) {
    const g = fixture()
    query(g.client, first, bytes)
    assert.equal(g.errors[0].code, expected)
    assert.deepEqual(g.writes, [])
    assert.deepEqual(g.observed, [])
  }
})

test('wrong reply types or reply sizes are rejected, not reflected', () => {
  for (const [name, reply, maxReplyBytes, result] of [
    [first, 'none', undefined, Buffer.from([0])],
    [second, 'wrapped', 2, undefined],
    [second, 'wrapped', 2, Buffer.alloc(0)],
    [second, 'wrapped', 2, Buffer.alloc(3)]
  ]) {
    const f = fixture({ extra: { [name]: { version: name === first ? '2' : '4', maxBytes: 16,
      reply, maxReplyBytes, decode: () => result } } })
    query(f.client, name, body)
    assert.equal(f.errors[0].code, 'FML_MESSAGE_REJECTED')
    assert.deepEqual(f.writes, [])
  }
})

test('ModList must confirm versions of consumed early channels before any advertisement', () => {
  for (const remote of [[[second, '4']], [[first, 'new']]]) {
    const f = fixture()
    query(f.client, first) // silent observer
    f.listed(remote)
    assert.equal(f.errors[0].code, 'NEGOTIATION_INVENTORY_CHANGED')
    assert.deepEqual(f.writes, [])
  }
})


test('ModList cannot replace a missing early query or reuse a consumed wrapped index', () => {
  const f = fixture()
  f.listed()
  assert.equal(f.errors[0].code, 'INVALID_EARLY_LOGIN_SEQUENCE')
  assert.deepEqual(f.writes, [])

  const g = fixture()
  query(g.client)
  query(g.client, second, body, 8)
  g.listed(undefined, 7)
  assert.equal(g.errors[0].code, 'INVALID_EARLY_LOGIN_SEQUENCE')
  assert.equal(g.writes.length, 1)
})

test('stock Forge TaCZ and Tweaks frames install separate lab state with only the genuine ACK', () => {
  const data = require('../evidence/fixtures/pw2-stock-early-login.json')
  const tacz = require('./addons/pw2-tacz-entity-sync')
  const tweaks = require('./addons/pw2-tacz-tweaks')
  const session = tacz.createPw2TaCzEntityMappingSession()
  let settings
  const declarations = { [tacz.CHANNEL]: tacz.VERSION, [tweaks.CHANNEL]: tweaks.VERSION }
  const handlers = {
    [tacz.CHANNEL]: session.handler,
    [tweaks.CHANNEL]: tweaks.createPw2TaczTweaksEarlyLogin(next => { settings = next })
  }
  const policy = buildPolicy({ earlyLogin: declarations }, { earlyLogin: handlers })
  // PW2 itself requires these channels. This deliberately reduced local
  // control isolates early dispatch; it does not satisfy stock pack preflight.
  const entries = [...Object.entries(declarations), [HANDSHAKE, 'FML3']]
  const inventory = checkStatus(status(entries), policy, {})
  const client = new EventEmitter()
  const writes = []; const errors = []
  client.write = (event, packet) => writes.push({ event, ...packet })
  const negotiation = attachFml3(client, { inventory, policy, onFailure: err => errors.push(err), report () {} })
  query(client, tacz.CHANNEL, Buffer.from(data.mappingHex, 'hex'), 0)
  query(client, tweaks.CHANNEL, Buffer.from(data.tweaksHex, 'hex'), 1)
  assert.deepEqual(errors, [])
  assert.equal(session.getMapping().size, 9)
  assert.ok(Object.isFrozen(settings))
  assert.deepEqual(writes.map(readReply), [
    { messageId: 0, channel: tacz.CHANNEL, payload: Buffer.from(data.ackHex, 'hex') }
  ])
  assert.throws(() => negotiation.validatePlayStart(), { code: 'INVALID_FML_SEQUENCE' })
})
