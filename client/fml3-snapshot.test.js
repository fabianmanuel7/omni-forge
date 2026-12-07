'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { Reader, integer, list, str } = require('./codecs')
const { readSnapshot } = require('./fml3')

const entry = ([name, id]) => Buffer.concat([str(name), integer(id)])
const pair = ([name, value]) => Buffer.concat([str(name), str(value)])
const packet = ({ entries = [], aliases = [], overrides = [], blocked = [] } = {}) =>
  Buffer.concat([list(entries, entry), list(aliases, pair), list(overrides, pair), list(blocked, integer)])

test('Forge snapshot preserves exact names, sparse IDs, remaps and blocked IDs', () => {
  // Six entries imply 16 bitmap slots. Exercise both sides of the boundary,
  // including out-of-order dense/sparse IDs and the largest legal wire ID.
  const entries = [
    ['test:first', 16], ['test:last', 0x7fffffff], ['test:dense0', 0],
    ['test:edge', 15], ['test:dense1', 1], ['test:sparse', 1234567]
  ]
  const aliases = [['test:old', 'test:first'], ['test:other', 'test:first']]
  const overrides = [['test:first', 'othermod']]
  const blocked = [9, 2147483647, 9]
  const parsed = readSnapshot(new Reader(packet({ entries, aliases, overrides, blocked })))
  assert.deepEqual([...parsed.entries], entries)
  assert.deepEqual([...parsed.aliases], aliases)
  assert.deepEqual([...parsed.overrides], overrides)
  assert.deepEqual(parsed.blocked, blocked)
})

test('Forge snapshot still rejects duplicate keys and both dense and sparse duplicate IDs', () => {
  assert.throws(() => readSnapshot(new Reader(packet({ entries: [['test:a', 0], ['test:a', 1]] }))), /Duplicate map key/)
  assert.throws(() => readSnapshot(new Reader(packet({ entries: [['test:a', 7], ['test:b', 7]] }))), /Repeated registry numeric ID/)
  assert.throws(() => readSnapshot(new Reader(packet({ entries: [['test:a', 2147483647], ['test:b', 2147483647]] }))), /Repeated registry numeric ID/)
  for (const section of ['aliases', 'overrides']) {
    assert.throws(() => readSnapshot(new Reader(packet({ [section]: [['test:a', 'test:b'], ['test:a', 'test:c']] }))), /Duplicate map key/)
  }
})

test('Forge snapshot still requires bounded counts, valid fields and no trailing bytes', () => {
  for (let section = 0; section < 4; section++) {
    const invalid = Buffer.concat([Buffer.alloc(section), integer(50001)])
    assert.throws(() => readSnapshot(new Reader(invalid)), /Invalid VarInt/)
  }
  const oversizedNumericId = Buffer.concat([integer(1), str('test:a'), Buffer.from('8080808008', 'hex')])
  assert.throws(() => readSnapshot(new Reader(oversizedNumericId)), /Invalid VarInt/)
  assert.throws(() => readSnapshot(new Reader(packet({ entries: [['TEST:case', 1]] }))), /Invalid resource/)
  assert.throws(() => readSnapshot(new Reader(packet({ aliases: [['test:a', 'invalidresource']] }))), /Invalid resource/)
  assert.throws(() => readSnapshot(new Reader(packet({ overrides: [['test:a', 'x'.repeat(257)]] }))), /Invalid VarInt/)
  assert.throws(() => readSnapshot(new Reader(Buffer.from([0, 0, 0]))), /Unexpected end/)
  assert.throws(() => readSnapshot(new Reader(Buffer.alloc(5))), /trailing/)
})

test('FML still checks a stock snapshot before acknowledging it', () => {
  const { EventEmitter } = require('node:events')
  const { wrap } = require('./codecs')
  const { attachFml3 } = require('./fml3')
  const { buildPolicy } = require('./policy')
  const name = 'minecraft:item'
  const handshake = 'fml:handshake'
  function run (contents) {
    const client = new EventEmitter()
    const acknowledged = []
    const errors = []
    client.write = (type, body) => acknowledged.push({ type, id: body.messageId })
    const fml = attachFml3(client, { inventory: { channels: new Map() },
      policy: buildPolicy(), report: () => {}, onFailure: error => errors.push(error) })
    function send (messageId, payload) {
      client.emit('login_plugin_request', { messageId, channel: 'fml:loginwrapper', data: wrap(handshake, payload) })
    }
    send(0, Buffer.concat([integer(1), Buffer.alloc(2), list([name], str), Buffer.alloc(1)]))
    send(1, Buffer.concat([integer(3), str(name), Buffer.from([1]), contents]))
    return { acknowledged, errors, fml }
  }
  const valid = run(packet({ entries: [['minecraft:stone', 1]] }))
  assert.deepEqual(valid.errors, [])
  assert.deepEqual(valid.acknowledged.map(row => row.id), [0, 1])
  assert.doesNotThrow(() => valid.fml.validatePlayStart())
  const invalid = run(packet({ entries: [['fixture:unsupported', 1]] }))
  assert.deepEqual(invalid.acknowledged.map(row => row.id), [0])
  assert.equal(invalid.errors[0]?.code, 'FML_MESSAGE_REJECTED')
  assert.match(invalid.errors[0].message, /Unsupported entry/)
})

test('FML invokes a config handler once and rejects a repeated config before acknowledging it', () => {
  const { EventEmitter } = require('node:events')
  const { wrap } = require('./codecs')
  const { attachFml3 } = require('./fml3')
  const { buildPolicy } = require('./policy')
  const client = new EventEmitter()
  const replies = []
  const errors = []
  const loaded = []
  const name = 'fixture.toml'
  const data = Buffer.from('setting = true\n')
  const policy = buildPolicy({ configurationFiles: { [name]: '1' } }, {
    configurationFiles: { [name]: { version: '1', load (payload) {
      loaded.push(Buffer.from(payload))
      return { setting: true }
    } } }
  })
  client.write = (_, packet) => replies.push(packet.messageId)
  attachFml3(client, { inventory: { channels: new Map() }, policy,
    report: () => {}, onFailure: error => errors.push(error) })
  function send (messageId, payload) {
    client.emit('login_plugin_request', { messageId, channel: 'fml:loginwrapper',
      data: wrap('fml:handshake', payload) })
  }
  send(1, Buffer.concat([integer(1), Buffer.alloc(4)]))
  const config = Buffer.concat([integer(4), str(name), integer(data.length), data])
  send(2, config)
  send(3, config)
  assert.deepEqual(loaded, [data])
  assert.deepEqual(replies, [1, 2])
  assert.equal(errors[0]?.code, 'INVALID_FML_SEQUENCE')
  assert.match(errors[0].message, /Repeated config/)
})
