'use strict'

const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { integer } = require('../codecs')
const { decodePackSophisticatedCorePlay: decode, createPackSophisticatedCoreObserver: create, PART_SIZE } =
  require('./pack-sophisticatedcore-network')
const packets = readFileSync(process.env.OMNI_SOPH_CORE_WRITERS ?? __dirname + '/pack-sophisticatedcore-network-writers.hex', 'utf8')
  .trim().split(/\r?\n/).map(hex => { assert.match(hex, /^(?:[0-9a-f]{2})+$/); return Buffer.from(hex, 'hex') })
const pos = { x: -18, y: -52, z: 71 }
const uuid = '00112233-4455-6677-8899-aabbccddeeff'
const tag = Buffer.from('0a000003000766697874757265000000f900', 'hex')
const hex = value => Buffer.from(value, 'hex')
function fragment (phase, stream) {
  return Buffer.concat([Buffer.from([0]), integer(stream.length + 1), Buffer.from([phase]), stream])
}

test('genuine Java settings, NBT and highlights are mapped to receive values', () => {
  assert.deepEqual(decode(packets[1]), { id: 5, kind: 'recent_crafted', tag, scopes: new Map() })
  assert.deepEqual(decode(packets[2]), { id: 6, kind: 'player_settings', tagKey: 'settings', tag })
  assert.deepEqual(decode(packets[6]), { id: 10, kind: 'settings_templates',
    indexed: new Map([[3, tag]]), named: new Map([['fixture', tag]]) })
  assert.deepEqual(decode(packets[11]), { id: 14, kind: 'datapack_settings_template', datapack: 'omni', name: 'test', tag })
  assert.deepEqual(decode(packets[12]), { id: 16, kind: 'block_highlights',
    highlights: new Map([[-8, [[pos]]]]), durationTicks: 38 })
})

test('genuine Java jukebox and slot events preserve targeting, counts and structured errors', () => {
  assert.deepEqual(decode(packets[3]), { id: 7, kind: 'disc_play', storageUuid: uuid, discItemId: 46,
    target: { type: 'block', ...pos } })
  assert.deepEqual(decode(packets[4]).target, { type: 'entity', entityId: 983 })
  assert.deepEqual(decode(packets[5]), { id: 8, kind: 'disc_stop', storageUuid: uuid })
  assert.deepEqual(decode(packets[7]), { id: 11, kind: 'additional_slot_info', inaccessible: [140],
    inaccessibleWithoutOverlay: [2], slotLimits: new Map([[140, 128]]), infinite: [4], filterItemIds: new Map([[7, 813]]) })
  assert.deepEqual(decode(packets[8]).icons, new Map([['minecraft:test', [140]]]))
  assert.deepEqual(decode(packets[9]), { id: 13, kind: 'slot_change_result', successful: true })
  assert.deepEqual(decode(packets[10]), { id: 13, kind: 'slot_change_result', successful: false,
    component: { text: 'fixture' }, upgradeSlots: [1], inventorySlots: [2], inventoryParts: [3] })
})

test('bytecode and Forge patch distinguish high-count slots and ordinary carried stack', () => {
  assert.deepEqual(decode(packets[0]), { id: 4, kind: 'slot_stack', windowId: 200, stateId: 231, slot: -1, stack: null })
  const container = decode(hex('03d109000201ad060000012c000001ad060300'))
  assert.deepEqual(container, { id: 3, kind: 'container_stacks', windowId: 209, stateId: 9,
    slots: [{ itemId: 813, count: 300, shareTag: null }, null], carried: { itemId: 813, count: 3, shareTag: null } })
  const slot = decode(Buffer.concat([hex('04c8e701000101ad060000012c'), tag]))
  assert.deepEqual(slot.stack, { itemId: 813, count: 300, shareTag: tag })
})

test('genuine Java fragment wrapping and bounded observer do not bypass inner direction', () => {
  const obs = create()
  assert.equal(decode(packets[13]).kind, 'fragment')
  const event = obs.observe(packets[13])
  assert.deepEqual(event, decode(packets[2]))
  event.tag[0] = 0
  assert.equal(obs.snapshot()[0].tag[0], 10)
  assert.throws(() => obs.observe(fragment(2, Buffer.from([1, 0]))), /inner type/)
  assert.throws(() => obs.observe(fragment(2, packets[13])), /inner type/)
  const full = fragment(1, Buffer.alloc(PART_SIZE))
  assert.equal(obs.observe(full), null)
  assert.throws(() => obs.observe(full), /Out-of-order/)
  assert.equal(obs.snapshot()[0].kind, 'player_settings')
  const middle = fragment(0, Buffer.alloc(PART_SIZE))
  assert.equal(obs.observe(full), null)
  for (let i = 0; i < 3; i++) assert.equal(obs.observe(middle), null)
  assert.throws(() => obs.observe(middle), /exceeds/)
  obs.observe(packets[3]); obs.observe(packets[5])
  assert.deepEqual(obs.snapshot().map(e => e.kind), ['player_settings', 'disc_stop'])
  obs.reset()
  assert.deepEqual(obs.snapshot(), [])
})

test('full size Java-generated multipart section reconstructs exact carried NBT', {
  skip: !process.env.OMNI_SOPH_CORE_FRAGMENTS
}, () => {
  const obs = create()
  assert.equal(obs.observe(readFileSync(join(process.env.OMNI_SOPH_CORE_FRAGMENTS, 'fragment-0.bin'))), null)
  const event = obs.observe(readFileSync(join(process.env.OMNI_SOPH_CORE_FRAGMENTS, 'fragment-1.bin')))
  assert.equal(event.kind, 'player_settings')
  assert.equal(event.tagKey, 'settings')
  assert.equal(event.tag.length, 1148560 + 18)
  assert.equal(event.tag.readInt32BE(13), 1148560)
})

test('passive semantics match join-time history replacement and null player settings ignore', () => {
  const obs = create()
  assert.equal(obs.passiveState().recentCrafted, null)
  const event = obs.observe(packets[14])
  assert.deepEqual(event.scopes, new Map([['minecraft:stonecutting', new Map([['minecraft:stone', [
    'minecraft:stone_bricks', 'minecraft:stone_slab', 'minecraft:stone_stairs', 'minecraft:stone_button'
  ]]])]]))
  assert.deepEqual(obs.passiveState().recentCrafted, event.scopes)
  event.scopes.clear()
  assert.equal(obs.passiveState().recentCrafted.size, 1)
  obs.observe(packets[15])
  assert.deepEqual(obs.passiveState().recentCrafted, new Map())
  obs.observe(packets[2]); obs.observe(packets[16])
  assert.deepEqual(obs.passiveState().playerSettings, new Map([['settings', tag.length]]))
  obs.observe(packets[6]); obs.observe(packets[11])
  assert.deepEqual(obs.passiveState().personalTemplates, { indexed: 1, named: 1 })
  assert.equal(obs.passiveState().datapackTemplateCount, 1)
  obs.observe(Buffer.from([10, 0, 0, 0, 0, 0, 0, 0, 0]))
  assert.deepEqual(obs.passiveState().personalTemplates, { indexed: 0, named: 0 })
})

test('fails closed for unsupported, malformed or trailing data', () => {
  for (const id of [1, 2, 9, 15]) assert.throws(() => decode(Buffer.from([id])), /serverbound/)
  for (const row of packets) {
    assert.throws(() => decode(row.subarray(0, -1)))
    assert.throws(() => decode(Buffer.concat([row, Buffer.from([0])])), /trailing/)
  }
  assert.throws(() => decode(hex('10ff7f')), /VarInt/)
  assert.throws(() => decode(hex('050a0000090001610affffffff')), /NBT length/)
  assert.throws(() => decode(hex('03d109ffff')), /collection/)
  assert.throws(() => decode(Buffer.from([17])), /discriminator/)
})
