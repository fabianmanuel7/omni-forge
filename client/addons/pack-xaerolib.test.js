'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { CHANNEL, VERSION, decodeXaeroLibClientbound, createXaeroLibAdapter } = require('./pack-xaerolib')

const packets = require('./pack-xaerolib-golden.json').map(hex => Buffer.from(hex, 'hex'))
const read = i => decodeXaeroLibClientbound(packets[i])

test('all XaeroLib inbound registrations use original Java writer bodies', () => {
  assert.equal(CHANNEL, 'xaerolib:main')
  assert.equal(VERSION, '1.0')
  assert.deepEqual(packets.map(packet => decodeXaeroLibClientbound(packet).kind), [
    'server_notice', 'dimension_notice', 'config_channel', 'enforced_config', 'profile_edit',
    'profile_info', 'profile_info', 'profile_delete'
  ])
  assert.equal(read(2).channelId, 'fixture:map_options')
  assert.equal(read(3).entries.find(item => item.optionId === 'label').tag.value, 'Mañana 🌎')
  const unset = read(3).entries.find(item => item.optionId === 'unset').tag
  assert.equal(unset.type, 10)
  assert.deepEqual(Object.keys(unset.value), [])
  assert.equal(read(4).profileId, 'example')
  assert.deepEqual(read(5), { kind: 'profile_info', entries: [{ id: 'example', name: 'Perfil 🌎' }], enforcedProfileId: 'example', reset: false })
  assert.deepEqual(read(6), { kind: 'profile_info', entries: [], enforcedProfileId: null, reset: true })
  assert.equal(read(7).profileId, 'example')
})

test('join notifications, config context and lifecycle remain passive', () => {
  const adapter = createXaeroLibAdapter()
  const client = new EventEmitter()
  client.write = () => assert.fail('join notice requires no outbound response')
  const reports = []
  for (const packet of packets) adapter.handler.play(packet, client, (name, event) => reports.push({ name, event }))
  assert.equal(adapter.handler.login, undefined)
  assert.equal(adapter.state().serverNotice, true)
  assert.equal(adapter.state().dimensionNotice, true)
  assert.equal(adapter.state().observed[0].configChannel, 'fixture:map_options')
  assert.equal(adapter.state().observed[0].reset, true)
  assert.ok(reports.every(({ event }) => !Object.hasOwn(event, 'profileId')))
  client.emit('respawn')
  assert.equal(adapter.state().dimensionNotice, false)
  assert.equal(adapter.state().serverNotice, true)
  client.emit('end')
  assert.deepEqual(adapter.state(), { serverNotice: false, dimensionNotice: false, currentChannel: null, retainedWireBytes: 0, observed: [] })
})

test('packets fail closed on incorrect direction and malformed markers, framing or NBT', () => {
  for (const packet of packets) {
    assert.throws(() => decodeXaeroLibClientbound(packet.subarray(0, -1)))
    assert.throws(() => decodeXaeroLibClientbound(Buffer.concat([packet, Buffer.of(0)])))
  }
  for (const id of [6, 8]) assert.throws(() => decodeXaeroLibClientbound(Buffer.of(id)), /serverbound-only/)
  assert.throws(() => decodeXaeroLibClientbound(Buffer.of(9)), /Unknown.*discriminator/)
  assert.throws(() => decodeXaeroLibClientbound(Buffer.of(0, 0)), /notification marker/)
  assert.throws(() => decodeXaeroLibClientbound(Buffer.from('050a0000090001650a7fffffff00', 'hex')), /NBT length/)
})
