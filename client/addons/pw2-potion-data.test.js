'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { makePw2ItemInventoryInstaller } = require('./pw2-item-inventory')
const { installPw2LivePotions, makePw2PotionInstaller, decodePw2PotionSetSlot, encodePw2PotionSetSlot } = require('./pw2-potion-data')

const SWIFT = 'minecraft:swiftness'
const REMEDY = 'deep_aether:remedy_potion'
const EMPTY = 'minecraft:empty'
const ITEM = 'minecraft:potion'
const ITEMS = 'minecraft:item'
const BASKET = 'farmersdelight:bamboo_basket'
const ALIAS = 'farmersdelight:basket'
const SHELL = 'minecraft:shulker_shell'
const STOCK_ITEM_COUNT = 17064
const names = [SWIFT, REMEDY, EMPTY, ...Array.from({ length: 101 }, (_, i) => 'test:potion_' + i)]
const entries = new Map(names.map((value, index) => [value, index + 177]))
const bodyTsv = table => Buffer.from('name\tid\n' + [...table].map(([name, id]) => name + '\t' + id + '\n').join(''))
const fixture = (entries, aliases = new Map(), overrides = new Map(), blocked = []) => ({ entries, aliases, overrides, blocked })

function itemView (potionItemId = 115) {
  const items = new Map([['minecraft:air', 0], [ITEM, potionItemId], [BASKET, 200], [SHELL, 400]])
  for (let i = items.size; i < STOCK_ITEM_COUNT; i++) items.set('test:item_' + i, 1024 + i)
  return makePw2ItemInventoryInstaller(bodyTsv(items))(
    fixture(items, new Map([[ALIAS, BASKET]]), new Map([[SHELL, 'supplementaries']]))
  )
}

const tag = name => {
  const raw = Buffer.from(name)
  const len = Buffer.alloc(2)
  len.writeUInt16BE(raw.length)
  return Buffer.concat([Buffer.of(10, 0, 0, 8, 0, 6), Buffer.from('Potion'), len, raw, Buffer.of(0)])
}
function setSlot (id, nbt, count = 1) {
  // Window -1 and slot -1 are signed outside the observed ordinary slot case.
  return Buffer.concat([Buffer.of(255), integer(32767), Buffer.of(255, 255, 1), integer(id), Buffer.of(count), nbt])
}

test('exact detached 104-row potion authority rejects stale IDs, aliases, and malformed evidence', () => {
  const install = makePw2PotionInstaller(bodyTsv(entries))
  const view = install(fixture(entries))
  assert.equal(view.count, 104)
  assert.deepEqual(view.getByName(REMEDY), { id: 178, name: REMEDY })
  assert.ok(Object.isFrozen(view))
  assert.ok(Object.isFrozen(view.getById(178)))
  const stale = new Map(entries).set(REMEDY, 4096)
  assert.throws(() => install(fixture(stale)), /same-boot authority/)
  assert.throws(() => install(fixture(entries, new Map([['test:wrong', SWIFT]]))), /remappings/)
  const duplicate = new Map(entries).set(REMEDY, entries.get(SWIFT))
  assert.throws(() => makePw2PotionInstaller(bodyTsv(duplicate)), /duplicate/)
  const bad = bodyTsv(entries).toString().replace('minecraft:swiftness\t177', 'minecraft:swiftness\t0177')
  assert.throws(() => makePw2PotionInstaller(Buffer.from(bad)), /native potion row/)
  assert.throws(() => makePw2PotionInstaller(bodyTsv(new Map([...entries].slice(1)))), /shape/)
})

test('round-trips observed Potion key and absent-tag layouts without numeric wire potion IDs', () => {
  const item = itemView()
  const table = makePw2PotionInstaller(bodyTsv(entries))(fixture(entries))
  const switched = new Map(entries).set(SWIFT, 2000)
  const newerTable = makePw2PotionInstaller(bodyTsv(switched))(fixture(switched))
  for (const [nbt, name] of [[tag(SWIFT), SWIFT], [tag(REMEDY), REMEDY], [Buffer.of(0), EMPTY]]) {
    const body = setSlot(115, nbt)
    const decoded = decodePw2PotionSetSlot(body, item, table)
    assert.deepEqual(decoded, {
      windowId: -1, stateId: 32767, slot: -1,
      stack: { id: 115, name: ITEM, count: 1 },
      potion: { id: entries.get(name), name }
    })
    assert.deepEqual(encodePw2PotionSetSlot(decoded, item, table), body)
    assert.ok(Object.isFrozen(decoded) && Object.isFrozen(decoded.stack) && Object.isFrozen(decoded.potion))
    assert.throws(() => encodePw2PotionSetSlot({ ...decoded }, item, table), /Unbound/)
    assert.throws(() => encodePw2PotionSetSlot(decoded, item, newerTable), /Unbound/)
    const newerDecoded = decodePw2PotionSetSlot(body, item, newerTable)
    assert.equal(newerDecoded.potion.id, switched.get(name))
    assert.deepEqual(encodePw2PotionSetSlot(newerDecoded, item, newerTable), body)
  }
})

test('fails closed for unknown/stale item or potion, malformed and unexpected NBT, or invalid framing', () => {
  const item = itemView()
  const table = makePw2PotionInstaller(bodyTsv(entries))(fixture(entries))
  const badViews = [{ registry: ITEMS, getById: () => ({ id: 115, name: ITEM }) }, undefined]
  for (const view of badViews) {
    assert.throws(() => decodePw2PotionSetSlot(setSlot(115, tag(SWIFT)), view, table), /installed/)
  }
  assert.throws(() => decodePw2PotionSetSlot(setSlot(115, tag(SWIFT)), itemView(116), table), /Unexpected item/)
  assert.throws(() => decodePw2PotionSetSlot(setSlot(115, tag('test:unknown')), item, table), /Unknown PW2 Potion/)
  assert.throws(() => decodePw2PotionSetSlot(setSlot(115, tag('Swiftness')), item, table), /Unexpected PW2 Potion/)
  assert.throws(() => decodePw2PotionSetSlot(setSlot(115, tag(EMPTY)), item, table), /Unexpected PW2 Potion/)
  assert.throws(() => decodePw2PotionSetSlot(setSlot(115, tag(SWIFT), 2), item, table), /Unexpected item or count/)
  assert.throws(() => decodePw2PotionSetSlot(setSlot(115, Buffer.of(10, 0, 0, 0)), item, table), /Unsupported PW2 potion stack tag/)
  const wrong = tag(SWIFT)
  wrong[6] = 77
  assert.throws(() => decodePw2PotionSetSlot(setSlot(115, wrong), item, table), /Unsupported PW2 potion stack tag/)
  const duplicateTag = Buffer.concat([tag(SWIFT).subarray(0, -1), tag(REMEDY).subarray(3)])
  assert.throws(() => decodePw2PotionSetSlot(setSlot(115, duplicateTag), item, table), /extra tags/)
  const body = setSlot(115, tag(SWIFT))
  for (let i = 0; i < body.length; i++) {
    assert.throws(() => decodePw2PotionSetSlot(body.subarray(0, i), item, table))
  }
  assert.throws(() => decodePw2PotionSetSlot(Buffer.concat([body, Buffer.of(0)]), item, table), /trailing/)
})

test('live potion projection checks the native name set without replaying recorded IDs', () => {
  const authority = readFileSync(join(__dirname, '../../evidence/fixtures/pw2-native-potion-authority.tsv'), 'utf8')
  const names = authority.trimEnd().split('\n').slice(1).map(line => line.split('\t')[0])
  const rows = new Map(names.reverse().map((name, i) => [name, i * 3 + 500]))
  const fresh = new Map([...rows].map(([name, id]) => [name, id + 10000]))
  const first = installPw2LivePotions(fixture(rows))
  const second = installPw2LivePotions(fixture(fresh))
  const id = rows.get(REMEDY)
  assert.equal(first.registry, ITEM)
  assert.equal(first.count, 104)
  assert.deepEqual(first.getByName(REMEDY), { id, name: REMEDY })
  assert.equal(first.getById(id), first.getByName(REMEDY))
  assert.equal(second.getById(id), undefined)
  assert.equal(second.getById(id + 10000).name, REMEDY)
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.getByName(EMPTY)))
  // A live projection is deliberately not a detached same-boot witness.
  assert.throws(() => decodePw2PotionSetSlot(setSlot(115, tag(REMEDY)), itemView(), first), /installed/)
  for (const mismatch of [
    fixture(new Map([...rows].slice(1))),
    fixture(new Map([...rows].map(([k, v]) => [k === REMEDY ? 'test:unknown_potion' : k, v]))),
    fixture(new Map(rows).set(REMEDY, rows.get(EMPTY))),
    ...[-1, 1.5, 0x80000000].map(bad => fixture(new Map(rows).set(REMEDY, bad))),
    fixture(rows, new Map([['test:old', REMEDY]])),
    fixture(rows, new Map(), new Map([[REMEDY, 'test']])),
    fixture(rows, new Map(), new Map(), [1])
  ]) assert.throws(() => installPw2LivePotions(mismatch))
  rows.clear()
  assert.equal(first.getById(id).name, REMEDY)
})

function nativeSnapshot (directory, registry) {
  for (let i = 1; i <= 28; i++) {
    const frame = readFileSync(join(directory, 'forge-registry-' + i + '.bin'))
    const reader = new Reader(frame)
    assert.equal(reader.count(255), 3)
    if (reader.resource() !== registry) continue
    assert.equal(reader.bool(), true)
    const snapshot = readSnapshot(reader)
    reader.finish()
    return snapshot
  }
  assert.fail('Missing original Forge registry: ' + registry)
}

const nativeDir = process.env.OMNI_PW2_POTION_DIR
test('native same-boot item + potion registries and original three PotionUtils writer bodies', { skip: !nativeDir }, () => {
  const read = file => readFileSync(join(nativeDir, file))
  const item = makePw2ItemInventoryInstaller(read('item-authority.tsv'))(nativeSnapshot(nativeDir, ITEMS))
  const potions = makePw2PotionInstaller(read('potion-authority.tsv'))(nativeSnapshot(nativeDir, ITEM))
  assert.equal(potions.count, 104)
  for (const [sample, name, stateId] of [['vanilla', SWIFT, 327], ['modded', REMEDY, 328], ['empty', EMPTY, 329]]) {
    const body = read('stock-inventory-potion-' + sample + '.bin')
    const decoded = decodePw2PotionSetSlot(body, item, potions)
    assert.deepEqual([decoded.windowId, decoded.stateId, decoded.slot], [0, stateId, 10])
    assert.deepEqual(decoded.stack, { ...item.getByName(ITEM), count: 1 })
    assert.deepEqual(decoded.potion, potions.getByName(name))
    assert.deepEqual(encodePw2PotionSetSlot(decoded, item, potions), body)
  }
})
