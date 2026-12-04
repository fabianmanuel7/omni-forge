'use strict'
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { decodePackXaeroWorldMap: decode, createPackXaeroWorldMapObserver, CHANNEL, VERSION } = require('./pack-xaero-network')
const { buildPolicy } = require('../policy')

const golden = new Map(readFileSync(join(__dirname, 'pack-xaero-network-golden.txt'), 'utf8').trimEnd().split('\n').map(row => {
  const [tag, name, wire] = row.split(' ')
  assert.equal(tag, 'OMNI_XWM')
  return [name, Buffer.from(wire, 'hex')]
}))
const uuid = '12345678-1234-5678-9abc-0123456789ab'

test('decodes all five exact World Map packet IDs from the original Java writers', () => {
  assert.equal(golden.size, 6)
  assert.deepEqual(decode(golden.get('level')), { kind: 'level_map_properties', levelMapId: -123456 })
  assert.deepEqual(decode(golden.get('handshake')), { kind: 'handshake', networkVersion: 3 })
  assert.deepEqual(decode(golden.get('update')), { kind: 'tracked_player', uuid, x: -10.25, y: 63.5, z: 1240, dimension: 'minecraft:overworld' })
  assert.deepEqual(decode(golden.get('remove')), { kind: 'tracked_player_remove', uuid })
  assert.deepEqual(decode(golden.get('reset')), { kind: 'tracked_player_reset' })
  assert.deepEqual(decode(golden.get('rules')), { kind: 'rules', allowCaveModeOnServer: true, allowNetherCaveModeOnServer: false })
})

test('Forge hook installs, observes without replies or location logs, applies remove/reset, rejects malformed payload', () => {
  const o = createPackXaeroWorldMapObserver()
  assert.equal(buildPolicy({ channels: { [CHANNEL]: VERSION } }, { channels: { [CHANNEL]: o.handler } }).channels.get(CHANNEL), o.handler)
  const reports = []
  const fake = { write: () => assert.fail('passive adapter should never send') }
  const play = label => o.handler.play(golden.get(label), fake, (event, state) => reports.push({ event, ...state }))
  for (const label of ['level', 'rules', 'handshake', 'update']) assert.equal(play(label), undefined)
  assert.equal(o.snapshot().networkVersion, 3)
  assert.equal(o.snapshot().tracked[0].uuid, uuid)
  assert.deepEqual(reports.at(-1), { event: 'xaero_world_map_observed', kind: 'tracked_player', packets: 4 })
  play('remove')
  assert.deepEqual(o.snapshot().tracked, [])
  play('update')
  play('reset')
  assert.deepEqual(o.snapshot().tracked, [])
  for (const wire of golden.values()) {
    assert.throws(() => decode(wire.subarray(0, -1)), /end of packet/)
    assert.throws(() => decode(Buffer.concat([wire, Buffer.of(0)])), /trailing/)
  }
  assert.throws(() => decode(Buffer.of(5)), /discriminator/)
  const invalid = Buffer.from(golden.get('rules'))
  invalid[4] = 10
  assert.throws(() => o.handler.play(invalid), /Invalid Xaero World Map NBT/)
  assert.equal(o.snapshot().observed, 7)
})
