'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { buildPolicy, checkStatus } = require('./policy')
const { attachFml3 } = require('./fml3')
const { Reader, wrap, integer, list, str, mapPairs } = require('./codecs')

const name = 'lab:post'
const core = 'fml:handshake'
const registry = 'minecraft:item'
const serverChannels = [[name, '1'], [core, 'FML3']]
const status = (required = true, version = '1') => ({
  version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, mods: [],
    channels: [{ name, version, required }, { name: core, version: 'FML3', required: true }] }
})

function setup (login, messages = 2) {
  const config = { version: '1', maxBytes: 2, maxReplyBytes: 1, messages, login }
  const policy = buildPolicy({ postLogin: { [name]: '1' } }, { postLogin: { [name]: config } })
  const inventory = checkStatus(status(), policy, {})
  const client = new EventEmitter()
  const errors = []; const writes = []
  client.write = (event, packet) => writes.push({ event, ...packet })
  const fml = attachFml3(client, { inventory, policy, onFailure: e => errors.push(e), report () {} })
  const send = (inner, payload, messageId = 9, outer = 'fml:loginwrapper') =>
    client.emit('login_plugin_request', { channel: outer, messageId, data: wrap(inner, payload) })
  const modList = (channels = serverChannels) => send(core, Buffer.concat([
    integer(1), list([], str), mapPairs(channels), list([registry], str), list([], str)
  ]), 1)
  const sync = () => send(core, Buffer.concat([integer(3), str(registry), Buffer.from([0])]), 2)
  return { errors, writes, fml, send, modList, sync, policy, client }
}

function unwrap (packet) {
  assert.equal(packet.event, 'login_plugin_response')
  const r = new Reader(packet.data)
  const result = [r.resource(), r.bytes()]
  r.finish()
  return result
}

test('post-list queries apply bounded handlers after registries without advertising play', () => {
  const installed = []
  const f = setup(packet => { installed.push(packet.readUInt8(0)); return Buffer.from([21]) })
  f.modList()
  const [channel, body] = unwrap(f.writes[0])
  assert.equal(channel, core)
  const r = new Reader(body)
  assert.equal(r.byte(), 2)
  assert.deepEqual(r.list(p => p.string()), [])
  assert.deepEqual(r.list(p => [p.resource(), p.string()]), [[core, 'FML3']])
  assert.equal(r.byte(), 0)
  r.finish()
  f.sync()
  assert.throws(() => f.fml.validatePlayStart(), { code: 'INVALID_POST_LOGIN_SEQUENCE' })
  f.send(name, Buffer.from([31]), 7)
  f.send(name, Buffer.from([12]), 19)
  assert.deepEqual(installed, [31, 12])
  assert.equal(f.writes[2].messageId, 7)
  assert.deepEqual(unwrap(f.writes[2]), [name, Buffer.from([21])])
  assert.equal(f.writes[3].messageId, 19)
  assert.deepEqual(unwrap(f.writes[3]), [name, Buffer.from([21])])
  assert.deepEqual(f.errors, [])
  f.fml.validatePlayStart()
  f.client.emit('custom_payload', { channel: name, data: Buffer.from([1]) })
  assert.equal(f.errors[0].code, 'UNSUPPORTED_PLAY_CHANNEL')
})

test('post-list declaration cannot satisfy required STATUS, version drift or missing ModList entries', () => {
  const f = setup(() => assert.fail('Unvalidated callback'))
  assert.throws(() => checkStatus(status(false), f.policy, {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
  assert.throws(() => checkStatus(status(true, '2'), f.policy, {}), { code: 'POST_LOGIN_STATUS_MISMATCH' })
  f.modList([[core, 'FML3']])
  assert.equal(f.errors[0].code, 'NEGOTIATION_INVENTORY_CHANGED')
  assert.deepEqual(f.writes, [])
})

test('pre-list, unfinished registries, raw and overlength post handlers never run', () => {
  for (const [state, payload, outer, error] of [
    ['start', Buffer.from([1]), undefined, 'INVALID_POST_LOGIN_SEQUENCE'],
    ['listed', Buffer.from([1]), undefined, 'INVALID_POST_LOGIN_SEQUENCE'],
    ['synced', Buffer.from([1]), name, 'UNKNOWN_LOGIN_CHANNEL'],
    ['synced', Buffer.alloc(0), undefined, 'POST_LOGIN_LENGTH'],
    ['synced', Buffer.alloc(3), undefined, 'POST_LOGIN_LENGTH']
  ]) {
    const f = setup(() => assert.fail('Unvalidated callback'))
    if (state !== 'start') f.modList()
    if (state === 'synced') f.sync()
    const writes = f.writes.length
    f.send(name, payload, 9, outer)
    assert.equal(f.errors[0].code, error)
    assert.equal(f.writes.length, writes)
  }
})

test('duplicates, excessive messages and invalid acknowledgments are rejected', () => {
  for (const [result, messages, id, expected] of [
    [Buffer.from([1]), 2, 9, 'INVALID_POST_LOGIN_SEQUENCE'],
    [Buffer.from([1]), 1, 10, 'INVALID_POST_LOGIN_SEQUENCE'],
    [Buffer.alloc(0), 2, 10, 'FML_MESSAGE_REJECTED'],
    [Buffer.from([1, 2]), 2, 10, 'FML_MESSAGE_REJECTED'],
    [undefined, 2, 10, 'FML_MESSAGE_REJECTED']
  ]) {
    let calls = 0
    const f = setup(() => { calls++; return result }, messages)
    f.modList()
    f.sync()
    f.send(name, Buffer.from([4]), 9)
    if (f.errors.length === 0) f.send(name, Buffer.from([4]), id)
    assert.equal(f.errors[0].code, expected)
    assert.equal(calls, 1)
    assert.equal(f.writes.length, expected === 'FML_MESSAGE_REJECTED' ? 2 : 3)
  }
})

test('post-list handlers cannot reuse an earlier Forge registry transaction ID', () => {
  const f = setup(() => assert.fail('Repeated transaction must not run a decoder'))
  f.modList()
  f.sync()
  f.send(name, Buffer.from([4]), 2)
  assert.equal(f.errors[0].code, 'INVALID_POST_LOGIN_SEQUENCE')
  assert.equal(f.writes.length, 2)
})

test('wrapped resource names are not normalized into an installed post handler', () => {
  const f = setup(() => assert.fail('Malformed channel name must not invoke callback'))
  f.modList()
  f.sync()
  f.send('\uFEFF' + name, Buffer.from([4]), 9)
  assert.equal(f.errors[0].code, 'FML_MESSAGE_REJECTED')
  assert.equal(f.writes.length, 2)
})
