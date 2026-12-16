'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { str, MAX_PACKET } = require('../codecs')
const { readLoginMod } = require('./pw2-passive-login-mods')

const boss = 'block_factorys_bosses:main'
const db = 'gundb:main'
const air = 'ic_air:main'
const bytes = (...arr) => Buffer.from(arr)
const int = x => { const b = Buffer.alloc(4); b.writeInt32BE(x); return b }
const double = n => { const b = Buffer.alloc(8); b.writeDoubleBE(n); return b }
const packet = (...args) => Buffer.concat(args)
const tag = (name, value, type = 6) => packet(bytes(type, 0, name.length), Buffer.from(name), value)
const player = packet(bytes(6, 10, 0, 0), tag('boss_no_hit', bytes(1), 1), tag('random', double(0.25)), bytes(0))
const level = bytes(7, 0, 0, 0, 1, 10, 0, 0, 0)
const map = packet(bytes(7, 0, 0, 0, 0, 10, 0, 0), tag('debugZ', double(2)), tag('debugX', double(0)),
  tag('debugY', double(-1)), bytes(0))
const config = packet(bytes(0), int(1), bytes(1), int(1), int(1), str('test'), Buffer.alloc(8),
  bytes(1, 1, 2, 1, 0), bytes(0, 0), str('test:asset'), int(-1), int(42), Buffer.alloc(4), bytes(1, 0), Buffer.alloc(8))
const table = packet(int(1), str('test:asset'), int(1), str('mass'), Buffer.alloc(4))
const upgrades = packet(bytes(6), table)
const aircraft = packet(bytes(7), table,
  int(3), str('inventory'), int(0), int(1), int(2),
  str('dye'), int(1), int(3), int(4), int(1),
  str('ingredient'), int(2), int(0), int(1), bytes(0), int(1),
  int(1), Buffer.alloc(16), // UI rectangle
  int(1), int(1), int(1), int(2), int(1), Buffer.alloc(64), bytes(1), // model transform
  int(1), int(1), Buffer.alloc(24), // passenger position
  int(1), Buffer.alloc(20), // bounding box
  int(1), Buffer.alloc(24), int(4)) // trail

test('stock boss sync keys are exact, unordered, typed and isolated from packet memory', () => {
  assert.deepEqual(readLoginMod(boss, player), { event: { id: 6, type: 'boss-player', random: 0.25, boss_no_hit: true } })
  assert.deepEqual(readLoginMod(boss, level), { event: { id: 7, type: 'boss-world' } })
  const copy = Buffer.from(map)
  const { event } = readLoginMod(boss, copy)
  copy.fill(0)
  assert.deepEqual(event, { id: 7, type: 'boss-map', debugX: 0, debugY: -1, debugZ: 2 })
  assert.ok(Object.isFrozen(event))
  for (const bad of [bytes(6, 10, 0, 0, 0), bytes(7, 0, 0, 0, 2, 10, 0, 0, 0), packet(bytes(6, 10, 0, 0),
    tag('random', double(2)), tag('random', double(2)), bytes(0)),
  packet(bytes(6, 10, 0, 0), tag('random', double(NaN)), tag('boss_no_hit', bytes(1), 1), bytes(0))]) {
    assert.throws(() => readLoginMod(boss, bad))
  }
})

test('data table decodes nested property groups, a Forge ingredient, a tagged key and scalar tail', () => {
  assert.deepEqual(readLoginMod(db, config), { event: { type: 'gundb-table', id: 0, count: 1 } })
  assert.equal(readLoginMod(db, bytes(0, 0, 0, 0, 0)).event.count, 0)
  for (const bad of [packet(bytes(0), int(-1)), packet(bytes(0), int(4097)),
    packet(bytes(0), int(1), bytes(2)), packet(bytes(0), int(1), bytes(0), int(0), bytes(0, 1, 1), str('test:asset'), Buffer.alloc(22))]) {
    assert.throws(() => readLoginMod(db, bad))
  }
})

test('vehicle sync projects bounded data tables, inventory and nested model metadata without retaining geometry', () => {
  assert.deepEqual(readLoginMod(air, upgrades), { event: { type: 'vehicle-upgrades', id: 6, count: 1, stats: 1, slots: 0 } })
  assert.deepEqual(readLoginMod(air, aircraft), { event: { type: 'vehicle-data', id: 7, count: 1, stats: 1, slots: 3 } })
  for (const bad of [packet(bytes(6), int(1025)), packet(bytes(7), table, int(1), str('future')),
    packet(bytes(6), int(2), table.subarray(4), table.subarray(4)),
    packet(bytes(6), int(1), str('a:b'), int(2), str('a'), int(0), str('a'), int(0)),
    packet(bytes(6), table.subarray(0, -4), int(0x7f800000))]) assert.throws(() => readLoginMod(air, bad))
})

test('every truncated prefix, trailing byte and foreign discriminator is rejected without a reply', () => {
  for (const [ch, frame] of [[boss, player], [boss, map], [boss, level], [db, config], [air, upgrades], [air, aircraft]]) {
    assert.equal(readLoginMod(ch, frame).reply, undefined)
    for (let i = 0; i < frame.length; i++) assert.throws(() => readLoginMod(ch, frame.subarray(0, i)))
    assert.throws(() => readLoginMod(ch, packet(frame, bytes(0))))
    assert.throws(() => readLoginMod(ch, bytes(255)))
    assert.throws(() => readLoginMod('unknown:channel', frame))
  }
  assert.throws(() => readLoginMod(db, Buffer.alloc(MAX_PACKET + 1)))
})

const puzzles = 'puzzlesapi:iteminteractions'
const value = JSON.stringify({ type: 'easyshulkerboxes:inmis', inventory_width: 9,
  inventory_height: 3, disallowed_items: ['demo:block'], nbt_key: 'inventory/Items' })
const providerRow = packet(str('demo:bag'), str(value))
const providers = packet(bytes(5, 1), providerRow)
const chest = bytes(1, 128, 1, 2, 0, 1, 3, 2, 0, 0)
const change = bytes(2, 2, 255, 255, 1, 7, 1, 10, 0, 0, 0)

test('Puzzles #5 immutable namespaced provider map and #1/#2 content and signed slot snapshots', () => {
  const copy = Buffer.from(providers)
  const { event } = readLoginMod(puzzles, copy)
  copy.fill(0)
  assert.equal(event.count, 1)
  assert.equal(Object.getPrototypeOf(event.providers), null)
  assert.deepEqual(event.providers['demo:bag'], JSON.parse(value))
  assert.ok(Object.isFrozen(event.providers['demo:bag'].disallowed_items))
  assert.deepEqual(readLoginMod(puzzles, chest), { event: { type: 'ender-chest-content', id: 1, stateId: 128,
    items: [null, { item: 3, count: 2, data: null }], carriedItem: null } })
  assert.deepEqual(readLoginMod(puzzles, change), { event: { type: 'ender-chest-slot', id: 2, stateId: 2, slot: -1,
    item: { item: 7, count: 1, data: { bytes: 4, empty: true } } } })
})

test('Puzzles rejects wrong direction, duplicates, unsafe JSON, invalid types and incomplete packets', () => {
  for (const frame of [providers, chest, change]) {
    for (let i = 0; i < frame.length; i++) assert.throws(() => readLoginMod(puzzles, frame.subarray(0, i)))
    assert.throws(() => readLoginMod(puzzles, packet(frame, bytes(0))))
  }
  for (const frame of [bytes(0), bytes(3), bytes(4), packet(bytes(5, 2), providerRow, providerRow)]) {
    assert.throws(() => readLoginMod(puzzles, frame))
  }
  for (const text of ['[]', 'null', 'invalid', '{"type":"future:type"}',
    '{"type":"easyshulkerboxes:map","__proto__":{}}', '{"type":"easyshulkerboxes:bundle","capacity":-1}',
    '{"type":"easyshulkerboxes:item","filter_container_items":"true"}',
    '{"type":"easyshulkerboxes:item","disallowed_items":["not a resource"]}']) {
    assert.throws(() => readLoginMod(puzzles, packet(bytes(5, 1), str('demo:bag'), str(text))))
  }
})

test('Ender Pack and Watches: exact #1 settings snapshots retain signed longs without replies or writes', () => {
  const ender = 'ender_pack:ender_pack'
  const watch = 'overclocked_watches:messages'
  assert.deepEqual(readLoginMod(ender, bytes(1, 0)), { event: { type: 'ender-pack-config', id: 1, extraSlotOnly: false } })
  assert.equal(readLoginMod(ender, bytes(1, 1)).event.extraSlotOnly, true)
  for (const bad of [bytes(0), bytes(1), bytes(1, 2), bytes(1, 0, 0)]) assert.throws(() => readLoginMod(ender, bad))
  const frame = packet(bytes(1, 1, 0), Buffer.alloc(13 * 8))
  for (let i = 0; i < 13; i++) frame.writeBigInt64BE(BigInt(i), 3 + 8 * i)
  frame.writeBigInt64BE(-9223372036854775808n, 3)
  frame.writeBigInt64BE(9223372036854775807n, frame.length - 8)
  assert.deepEqual(readLoginMod(watch, frame), { event: { type: 'watch-config', id: 1,
    dayNightCycleAllowed: true, useLongTimeDelta: false, longTimeDelta: '-9223372036854775808',
    durability: ['1', '2', '3'], charges: ['4', '5', '6'], cooldownMinutes: ['7', '8', '9'],
    timeAdvancementTicks: ['10', '11', '9223372036854775807'] } })
  for (let n = 0; n < frame.length; n++) assert.throws(() => readLoginMod(watch, frame.subarray(0, n)))
  assert.throws(() => readLoginMod(watch, packet(frame, bytes(0))))
  frame[1] = 2
  assert.throws(() => readLoginMod(watch, frame), /boolean/)
  frame[0] = 0
  assert.throws(() => readLoginMod(watch, frame), /discriminator/)
})

test('KleeSlabs typed registry batches enforce stock bounds and inert converter identifiers', () => {
  const channel = 'kleeslabs:network'
  const converter = 'net.blay09.mods.kleeslabs.converter.SmartSlabConverter'
  const row = packet(str(converter), str('test:a'), str('test:b'))
  const frame = packet(bytes(0, 1, 0, 1), row)
  assert.deepEqual(readLoginMod(channel, frame), { event: { type: 'slab-registry-part', id: 0, first: true,
    count: 1, entries: [{ converter, single: 'test:a', double: 'test:b' }] } })
  const batch = packet(bytes(0, 0, 0, 20), ...Array(20).fill(row))
  assert.equal(readLoginMod(channel, batch).event.count, 20)
  for (let i = 0; i < frame.length; i++) assert.throws(() => readLoginMod(channel, frame.subarray(0, i)))
  for (const bad of [bytes(0, 0, 0, 0), bytes(0, 1, 0, 21), bytes(0, 0, 255, 255),
    packet(bytes(0, 2, 0, 1), row), packet(bytes(0, 1, 0, 1), str('other.Class'), str('a:b'), str('c:d')),
    packet(frame, bytes(0))]) assert.throws(() => readLoginMod(channel, bad))
})

test('Underlay reads fixed-size position keys and validates compounds in snapshots and deltas', () => {
  const channel = 'underlay:main'
  const key = Buffer.alloc(8, 255)
  const entry = packet(key, bytes(10, 0, 0, 0))
  const pos = { x: -1, y: -1, z: -1 }
  assert.deepEqual(readLoginMod(channel, packet(bytes(0), int(0))), { event: { type: 'overlay-sync', id: 0, count: 0, tagBytes: 0 } })
  const frame = packet(bytes(0), int(1), entry)
  assert.deepEqual(readLoginMod(channel, frame), { event: { type: 'overlay-sync', id: 0, count: 1, tagBytes: 4 } })
  assert.deepEqual(readLoginMod(channel, packet(bytes(1), entry)), { event: { type: 'overlay-add', id: 1, pos, tagBytes: 4 } })
  assert.deepEqual(readLoginMod(channel, packet(bytes(2), key)), { event: { type: 'overlay-remove', id: 2, pos } })
  for (let i = 0; i < frame.length; i++) assert.throws(() => readLoginMod(channel, frame.subarray(0, i)))
  for (const bad of [packet(bytes(0), int(-1)), packet(bytes(0), int(32769)), packet(bytes(0), int(2), entry, entry),
    packet(bytes(1), key, bytes(0)), packet(bytes(2), entry), packet(bytes(3), key)]) assert.throws(() => readLoginMod(channel, bad))
})

test('Balm login rejects unaudited schemas, wrong discriminator or legacy Waystones packets', () => {
  for (const bad of [bytes(10), bytes(0), packet(bytes(0), str('test:common'), bytes(0, 0)),
    packet(bytes(0), str('waystones:common'), bytes(0, 0))]) assert.throws(() => readLoginMod('balm:network', bad))
})

test('PuzzlesLib capabilities use a keyed VarInt holder and a strict NBT compound', () => {
  const channel = 'puzzleslib:1'
  const key = 'demo:capability'
  for (const id of [0, 1]) {
    const head = packet(bytes(id), str(key), bytes(0x80, 1))
    const frame = packet(head, bytes(10, 0, 0, 0))
    assert.deepEqual(readLoginMod(channel, frame), { event: {
      type: id ? 'player-capability' : 'entity-capability', id, key, holder: 128, tagBytes: 4
    } })
    for (let i = 0; i < frame.length; i++) assert.throws(() => readLoginMod(channel, frame.subarray(0, i)))
    for (const suffix of [bytes(0), bytes(10, 0, 0, 0, 0), bytes(10, 0, 1, 97, 0)]) {
      assert.throws(() => readLoginMod(channel, packet(head, suffix)))
    }
  }
  assert.throws(() => readLoginMod(channel, bytes(3, 0)), /discriminator/) // owned by HUD
})

test('PuzzlesLib uses current entity IDs and exact Mutant Monsters spawn extensions without retaining raw data', () => {
  const { readFileSync } = require('node:fs')
  const { integer } = require('../codecs')
  const { installPw2LiveTailCatalog } = require('../pw2-live-fluid-catalogs')
  const channel = 'puzzleslib:1'
  const rows = readFileSync(require.resolve('../pw2-live-world-entities-authority.tsv'), 'ascii').trimEnd().split('\n').slice(1)
  const entities = installPw2LiveTailCatalog('minecraft:entity_type', {
    entries: new Map(rows.map(line => {
      const [name, id] = line.split('\t')
      return [name, Number(id) + 10000]
    })), aliases: new Map(), overrides: new Map(), blocked: []
  })
  const read = frame => readLoginMod(channel, frame, entities)
  const make = (name, extra, pos = Buffer.alloc(24), velocity = Buffer.alloc(6)) => packet(bytes(2, 7), Buffer.alloc(16),
    integer(entities.getByName(name).id), pos, bytes(0, 0, 0, 0), velocity, integer(extra.length), extra)
  const animation = packet(int(-1), int(7))
  const zombie = packet(animation, bytes(2, 0, 0xff, 0xff, 0xff, 0xff, 15, 4))
  const arms = bytes(4, 1, 2, 3, 4)
  const enderman = packet(animation, bytes(0, 1), arms, arms)
  const block = packet(integer(88), str('minecraft:player'))
  for (const [name, extra] of [['mutant_zombie', zombie], ['mutant_enderman', enderman],
    ['throwable_block', block], ['throwable_block', bytes(2, 0)]]) {
    const key = 'mutantmonsters:' + name
    const frame = make(key, extra)
    assert.deepEqual(read(frame), { event: { type: 'additional-entity-data', id: 2, key,
      typeId: entities.getByName(key).id, extraBytes: extra.length } })
    for (let i = 0; i < frame.length; i++) assert.throws(() => read(frame.subarray(0, i)))
    assert.throws(() => read(make(key, packet(extra, bytes(1)))))
    assert.throws(() => readLoginMod(channel, frame))
    assert.throws(() => readLoginMod(channel, frame, { ...entities }))
  }
  const z = 'mutantmonsters:mutant_zombie'
  for (const frame of [make('minecraft:pig', zombie), make(z, enderman),
    make('mutantmonsters:mutant_enderman', packet(animation, bytes(1, 1, 0, 0))),
    make('mutantmonsters:throwable_block', packet(integer(88), str('unknown:owner'))),
    make(z, zombie, packet(double(NaN), Buffer.alloc(16))),
    make(z, zombie, Buffer.alloc(24), bytes(127, 255, 0, 0, 0, 0))]) assert.throws(() => read(frame))
})

test('Placebo broadcasts and reload events: no client-originated buttons or missing IDs, no implicit null NBT', () => {
  const read = b => readLoginMod('placebo:placebo', b)
  const cosmetic = packet(bytes(1, 0, 1), Buffer.alloc(16))
  assert.deepEqual(read(cosmetic), { event: { type: 'placebo-cosmetic', id: 1, cosmetic: 'trails' } })
  cosmetic[1] = 1
  assert.equal(read(cosmetic).event.cosmetic, 'wings')
  const path = 'test'
  const frame = packet(bytes(3), str(path), str('demo:entry'), bytes(10, 0, 0, 0))
  assert.deepEqual(read(frame), { event: { type: 'placebo-content', id: 3, path, key: 'demo:entry', tagBytes: 4 } })
  for (const id of [2, 4]) assert.equal(read(packet(bytes(id), str(path))).event.path, path)
  for (const bad of [bytes(0, 1), bytes(1, 1, 0), packet(bytes(1, 2, 1), Buffer.alloc(16)), packet(bytes(2), str('x'.repeat(51))),
    packet(bytes(3), str(path), str('demo:entry'), bytes(0)), packet(frame, bytes(0))]) assert.throws(() => read(bad))
  for (const sample of [frame, cosmetic]) {
    for (let i = 0; i < sample.length; i++) assert.throws(() => read(sample.subarray(0, i)))
  }
})
