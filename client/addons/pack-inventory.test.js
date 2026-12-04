'use strict'

const { EventEmitter } = require('node:events')
const { readFileSync } = require('node:fs')
const { gunzipSync } = require('node:zlib')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { integer } = require('../codecs')
const { REGISTRY, createItemIndex, decodeInventoryPacket, createPackInventoryObserver } = require('./pack-inventory')

const empty = Buffer.of(0)
const nbt = Buffer.from('0a00000800014b00017600', 'hex')
const item = (id, count = 1, tag = empty) => Buffer.concat([Buffer.of(1), integer(id), Buffer.of(count), tag])
const windowItems = (id, seq, items, carried = empty) =>
  Buffer.concat([Buffer.of(id), integer(seq), integer(items.length), ...items, carried])
const setSlot = (id, seq, slot, stack) => {
  const index = Buffer.alloc(2)
  index.writeInt16BE(slot)
  return Buffer.concat([Buffer.of(id), integer(seq), index, stack])
}
const snapshot = entries => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [] })
const minimum = [['minecraft:air', 0], ['minecraft:stone', 1], ['create:wrench', 7268]]

test('passive player snapshots, normalized -2 updates, cursor and isolated other containers', () => {
  const client = Object.assign(new EventEmitter(), {
    version: '1.20.1', write: () => assert.fail('Passive observer wrote a packet'),
    customPackets: { '1.20': { play: { toClient: { types: { packet_declare_recipes: 'existing' } } } } }
  })
  const errors = []
  const seen = []
  client.on('error', error => errors.push(error.message))
  const model = createPackInventoryObserver({ report: (event, value) => seen.push([event, value]) })
  const index = model.install(snapshot(minimum), client)
  assert.equal(client.customPackets['1.20'].play.toClient.types.packet_declare_recipes, 'existing')
  assert.equal(index.identifiers.get('create:wrench'), 7268)
  index.ids.clear()
  const full = Array(46).fill(empty)
  full[36] = item(7268)
  client.emit('window_items', { body: windowItems(0, 32767, full, item(1, 8)) })
  assert.equal(model.state().slots[36].item, 'create:wrench')
  assert.equal(model.state().playerStateId, 32767)
  assert.equal(model.state().carried.count, 8)
  assert.deepEqual(seen, [['forge_player_inventory_validated', { slots: 46, present: 1, fullUpdates: 1 }]])
  client.emit('set_slot', { body: setSlot(-2, 0, 0, empty) })
  client.emit('set_slot', { body: setSlot(-2, 0, 36, item(1, 2, nbt)) })
  client.emit('set_slot', { body: setSlot(-2, 0, 40, item(7268)) })
  client.emit('set_slot', { body: setSlot(-1, 0, -1, empty) })
  client.emit('set_slot', { body: setSlot(0, 0, 10, item(7268)) })
  client.emit('window_items', { body: windowItems(1, 4, [item(1)], item(1)) })
  client.emit('held_item_slot', { slot: 5 })
  assert.equal(model.state().slots[36], null)
  assert.deepEqual(model.state().slots[8], { id: 1, item: 'minecraft:stone', count: 2, nbtBytes: nbt.length })
  assert.equal(model.state().slots[45].item, 'create:wrench')
  assert.equal(model.state().slots[10].item, 'create:wrench')
  assert.equal(model.state().carried, null)
  assert.equal(model.state().otherContainerUpdates, 1)
  assert.equal(model.state().selectedHotbar, 5)
  client.emit('window_items', { body: windowItems(0, 1, [...full.slice(0, -1), item(2000)]) })
  assert.match(errors[0], /Unknown item/)
  assert.equal(model.state().fullUpdates, 1) // no partial state from the malformed packet
  assert.equal(model.state().slots[36], null)
  client.emit('respawn')
  assert.equal(model.state().slots[10], undefined)
})

test('bounded packet shapes fail closed on unknown registry IDs, malformed NBT and lengths', () => {
  const { ids } = createItemIndex(snapshot(minimum))
  assert.throws(() => createItemIndex(snapshot([...minimum, ['create:other', 7268]])), /Invalid Forge item/)
  assert.throws(() => createItemIndex({ ...snapshot(minimum), blocked: [1] }), /Invalid blocked/)
  for (const [name, body, error] of [
    ['window_items', Buffer.concat([Buffer.of(1, 0), integer(513)]), /Invalid VarInt/],
    ['window_items', windowItems(0, 2, [empty]), /player inventory size/],
    ['set_slot', setSlot(-3, 0, -1, empty), /window ID/],
    ['set_slot', setSlot(-1, 0, 0, empty), /carried inventory slot/],
    ['set_slot', setSlot(-2, 0, 41, empty), /direct player inventory slot/],
    ['set_slot', setSlot(0, 0, 6, item(0)), /Present air/],
    ['set_slot', setSlot(0, 0, 1, item(7)), /Unknown item/],
    ['set_slot', setSlot(0, 0, 2, item(1, 1, Buffer.of(10, 0, 0, 9, 0))), /Unexpected end/],
    ['set_slot', setSlot(0, 0, 2, item(1, 127, Buffer.of(1))), /Expected compound/],
    ['set_slot', Buffer.concat([setSlot(0, 0, 2, empty), empty]), /trailing/],
    ['set_slot', setSlot(0, 32768, 2, empty), /Invalid VarInt/]
  ]) assert.throws(() => decodeInventoryPacket(name, body, ids), error)
})

test('Forge item aliases are name-only, overrides are pinned and blocked IDs cannot become items', () => {
  const input = { ...snapshot([...minimum, ['minecraft:pumpkin_pie', 1065]]),
    aliases: new Map([['test:a', 'test:b'], ['test:b', 'minecraft:pumpkin_pie'], ['minecraft:stone', 'test:a']]),
    overrides: new Map([['minecraft:pumpkin_pie', 'create_central_kitchen']]), blocked: [1000] }
  const index = createItemIndex(input)
  assert.equal(index.resolveIdentifier('test:a'), 1065)
  assert.equal(index.resolveIdentifier('minecraft:stone'), 1)
  assert.equal(index.ids.get(1065), 'minecraft:pumpkin_pie')
  assert.equal(index.ids.size, 4)
  assert.deepEqual(index.blocked, new Set([1000]))
  assert.throws(() => decodeInventoryPacket('set_slot', setSlot(0, 0, 0, item(1000)), index.ids), /Unknown item/)
  assert.throws(() => createItemIndex({ ...input,
    overrides: new Map([['minecraft:pumpkin_pie', 'unverified']]) }), /Unsupported Forge item override/)
  assert.throws(() => createItemIndex({ ...input, aliases: new Map([['test:a', 'test:b']]) }), /Unmapped/)
  assert.throws(() => createItemIndex({ ...input,
    aliases: new Map([['test:a', 'test:b'], ['test:b', 'test:a']]) }), /Cyclic/)
})

const exactTsv = process.env.OMNI_FORGE_ITEM_REGISTRY_TSV
const exactLevelDat = process.env.OMNI_FORGE_ITEM_REGISTRY_LEVEL_DAT
test('exact Forge 47.4.10 pack item registry preserves numeric IDs and resolves vanilla and modded slots',
  { skip: !exactTsv }, () => {
    const rows = readFileSync(exactTsv, 'utf8').trimEnd().split('\n')
      .map(line => line.split('\t'))
      .filter(([registry]) => registry === REGISTRY)
      .map(([, id, item]) => [item, Number(id)])
    assert.equal(rows.length, 9040)
    const saved = snapshot(rows)
    if (exactLevelDat) {
      const { parseUncompressed, simplify } = require('prismarine-nbt')
      const fixture = simplify(parseUncompressed(gunzipSync(readFileSync(exactLevelDat), { maxOutputLength: 16777216 }), 'big'))
      const exported = fixture.fml.Registries[REGISTRY]
      assert.equal(exported.ids.length, rows.length)
      saved.aliases = new Map(exported.aliases.map(({ K, V }) => [K, V]))
      saved.overrides = new Map(exported.overrides.map(({ K, V }) => [K, V]))
      saved.blocked = exported.blocked
    }
    const { ids, identifiers, overrides, aliases, blocked, resolveIdentifier } = createItemIndex(saved)
    if (exactLevelDat) {
      assert.deepEqual([...aliases], [['farmersdelight:basket', 'farmersdelight:bamboo_basket']])
      assert.equal(resolveIdentifier('farmersdelight:basket'), 1730)
      assert.deepEqual(Object.fromEntries(overrides), {
        'minecraft:hanging_roots': 'immersive_weathering',
        'minecraft:pumpkin_pie': 'create_central_kitchen',
        'minecraft:shulker_shell': 'supplementaries'
      })
      assert.equal(blocked.size, 0)
      const { stack } = decodeInventoryPacket('set_slot', setSlot(0, 0, 0, item(1065)), ids, overrides)
      assert.equal(stack.overrideOwner, 'create_central_kitchen')
    }
    assert.equal(ids.size, rows.length)
    assert.equal(identifiers.get('minecraft:air'), 0)
    const selected = [797, 1310, 2153, 7268, 8765]
    const body = windowItems(3, 19, selected.map(id => item(id)), item(1310, 1, nbt))
    const decoded = decodeInventoryPacket('window_items', body, ids)
    assert.deepEqual(decoded.slots.map(({ item }) => item), ['minecraft:diamond_sword',
      'tetra:modular_sword', 'waystones:waystone', 'create:wrench', 'supplementaries:rope'])
    assert.equal(decoded.carried.nbtBytes, nbt.length)
  })
