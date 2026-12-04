'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { parseUncompressed } = require('prismarine-nbt')
const { CHANNEL, VERSION, decodeSupplementariesClientbound, createSupplementariesNetworkAdapter } = require('./pack-supplementaries-network')
const packets = require('./pack-supplementaries-network.golden.json').map(hex => Buffer.from(hex, 'hex'))
const readId = id => decodeSupplementariesClientbound(packets.find(b => b[0] === id))

test('every exact Supplementaries Java clientbound packet frame decodes, in both duplicate and optional flows', () => {
  assert.equal(CHANNEL, 'supplementaries:channel')
  assert.equal(VERSION, '0')
  assert.deepEqual([...new Set(packets.map(b => b[0]))], [...Array.from({ length: 20 }, (_, i) => i), 31, 32, 33])
  assert.deepEqual(packets.map(p => decodeSupplementariesClientbound(p).kind), [
    'speaker', 'globe', 'login_names', 'trades', 'knockback', 'antique_ink', 'songs', 'sliding_block',
    'hourglass_data', 'captured_mobs', 'selected_song', 'particle', 'trades', 'notes', 'open_config_ui',
    'ambient_light', 'flute_parrots', 'explosion_effect', 'slimed', 'cannon_ui', 'quiver', 'party_creeper',
    'pickle_visual', 'pickle_visual'
  ])
  assert.equal(readId(0).mode, 'title')
  assert.equal(readId(0).filtered.text, '<filtered>')
  assert.equal(readId(7).movedStateId, 1)
  assert.equal(readId(7).direction, 'south')
  assert.deepEqual(readId(3), readId(12))
  assert.equal(readId(3).offers[0].demand, -3)
  assert.equal(readId(3).offers[0].result.count, 3)
  assert.equal(readId(11).type, 'confetti')
  assert.equal(readId(11).extraData, -9)
  assert.deepEqual(readId(13).notes, [-4, 120])
  assert.deepEqual(readId(17).offsets, [{ x: 2, y: -2, z: 5 }])
  assert.equal(readId(17).sourceId, -1)
  assert.equal(readId(31).stack.count, 3)
  assert.equal(packets.slice(-2).map(decodeSupplementariesClientbound)[1].playerId, null)
})

test('real join-era data paths decode; username observations discard identifying values', () => {
  const client = new EventEmitter()
  client.write = () => assert.fail('passive adapter cannot send')
  const adapter = createSupplementariesNetworkAdapter()
  let summary
  for (const packet of packets) {
    adapter.handler.play(packet, client, (_, s) => { summary = s })
    if (packet[0] === 2) assert.deepEqual(summary, { kind: 'login_names', entriesCount: 1 })
  }
  const { latest } = adapter.state()
  assert.deepEqual(latest.login_names, { kind: 'login_names', entriesCount: 1 })
  assert.equal(parseUncompressed(latest.globe.nbt, 'big').value.seed.value[1], 42)
  assert.equal(parseUncompressed(latest.songs.entries[0], 'big').value.name.value, 'codec_fixture')
  assert.equal(parseUncompressed(latest.hourglass_data.entries[0], 'big').value.duration.value, 60)
  assert.equal(parseUncompressed(latest.captured_mobs.entries[0], 'big').value.light_level.value, 3)
  assert.equal(parseUncompressed(latest.captured_mobs.fish, 'big').value.fish_index.value, 1)
  assert.deepEqual(decodeSupplementariesClientbound(Buffer.from('0800000000', 'hex')).entries, [])
  assert.equal(decodeSupplementariesClientbound(Buffer.from('090000000000', 'hex')).fish, null)
  assert.deepEqual(latest.ambient_light.levels, [['minecraft:the_nether', 22]])
  latest.globe.nbt[0] = 0
  assert.equal(adapter.state().latest.globe.nbt[0], 10)
  client.emit('respawn')
  assert.deepEqual(Object.keys(adapter.state().latest), ['globe', 'login_names', 'songs', 'hourglass_data', 'captured_mobs', 'ambient_light'])
  client.emit('end')
  assert.deepEqual(adapter.state(), { latest: {}, retainedWireBytes: 0 })
})

test('rejects wrong direction, corrupt NBT and partially framed packets', () => {
  for (let i = 20; i <= 30; i++) assert.throws(() => decodeSupplementariesClientbound(Buffer.of(i)), /serverbound-only/)
  assert.throws(() => decodeSupplementariesClientbound(Buffer.of(34)), /Unknown.*discriminator/)
  for (const packet of packets.slice(0, -2)) {
    assert.throws(() => decodeSupplementariesClientbound(packet.subarray(0, -1)))
    assert.throws(() => decodeSupplementariesClientbound(Buffer.concat([packet, Buffer.of(0)])))
  }
  assert.throws(() => decodeSupplementariesClientbound(Buffer.from('010a0000090000097fffffff00', 'hex')), /NBT length/)
  assert.throws(() => decodeSupplementariesClientbound(Buffer.of(5, 0)), /end of packet/)
  assert.throws(() => decodeSupplementariesClientbound(Buffer.alloc(1024 * 1024 + 1)), /packet length/)
})
