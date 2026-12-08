'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { Reader, integer } = require('../codecs')
const { installPw2LiveItems, makePw2ItemInventoryInstaller, isPw2ItemInventoryView, decodePw2InventoryPacket, verifyPw2NativeInventory } = require('./pw2-item-inventory')

const old = 'farmersdelight:basket'
const basket = 'farmersdelight:bamboo_basket'
const shell = 'minecraft:shulker_shell'
const pick = 'minecraft:diamond_pickaxe'
const makeTsv = entries => Buffer.from('name\tid\n' + Array.from(entries, ([name, id]) => name + '\t' + id + '\n').join(''))
function snapshot () {
  const entries = new Map([['minecraft:air', 0], [basket, 0x7ffffffe], [shell, 31], [pick, 20]])
  for (let i = entries.size; i < 17064; i++) entries.set('test:item_' + i, i + 256)
  return { entries, aliases: new Map([[old, basket]]), overrides: new Map([[shell, 'supplementaries']]), blocked: [] }
}
const src = snapshot()
const view = makePw2ItemInventoryInstaller(makeTsv(src.entries))(src)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const present = (id, count = 1, tag = Buffer.of(0)) => Buffer.concat([Buffer.of(1), integer(id), Buffer.of(count), tag])
const slot = (id, idx, value) => {
  const bytes = Buffer.alloc(2)
  bytes.writeInt16BE(idx)
  return Buffer.concat([Buffer.of(id & 255), integer(322), bytes, value])
}

test('item projection checks all original keys/IDs, remaps and detaches them from the incoming snapshot/table', () => {
  const snap = snapshot()
  const tsv = makeTsv(snap.entries)
  const make = makePw2ItemInventoryInstaller(tsv)
  const v = make(snap)
  assert.equal(v.count, 17064)
  assert.ok(isPw2ItemInventoryView(v) && !isPw2ItemInventoryView({ ...v }))
  assert.ok(Object.isFrozen(v) && Object.isFrozen(v.override) && Object.isFrozen(v.getByName(basket)))
  assert.deepEqual(v.getById(0x7ffffffe), { id: 0x7ffffffe, name: basket })
  assert.equal(v.getById(0x7fffffff), undefined)
  assert.equal(v.getByName(old), undefined)
  assert.deepEqual(v.resolveName(old), v.getByName(basket))
  assert.equal(v.behaviorApplied, false)
  assert.deepEqual(v.override, { canonicalName: shell, canonicalId: 31, owner: 'supplementaries' })
  snap.entries.set('test:item_4', 811111)
  assert.throws(() => make(snap), /disagrees/)
  snap.entries.clear(); snap.aliases.clear(); snap.overrides.clear(); tsv.fill(255)
  assert.deepEqual(v.getById(260), { id: 260, name: 'test:item_4' })
  assert.deepEqual(v.resolveName(old), v.getByName(basket))
})

test('item authority rejects malformed, oversized, duplicate, missing and unapproved entries or remaps', () => {
  const snap = snapshot()
  const valid = makeTsv(snap.entries)
  assert.throws(() => makePw2ItemInventoryInstaller(valid.subarray(0, -1)), /row/)
  assert.throws(() => makePw2ItemInventoryInstaller(Buffer.alloc(2 * 1024 * 1024 + 1)), /table/)
  for (const line of ['ab:n\t00', 'ab:n\t7\r', 'ab:n\t2147483648', 'test:item_4\t2', 'x:y\t260', 'ab:n!\t1']) {
    const table = Buffer.concat([valid.subarray(0, valid.lastIndexOf(10, valid.length - 2) + 1), Buffer.from(line + '\n')])
    assert.throws(() => makePw2ItemInventoryInstaller(table), /row/)
  }
  assert.throws(() => makePw2ItemInventoryInstaller(valid)(Object.assign({}, snap, { aliases: new Map() })), /basket alias/)
  assert.throws(() => makePw2ItemInventoryInstaller(valid)(Object.assign({}, snap, { overrides: new Map([[shell, 'wrong']]) })), /owner/)
})

test('typed cursor, direct inventory, normal slots and content carry identify canonical items with only bounded share metadata', () => {
  const tag = Buffer.from('0a000003000644616d6167650000001100', 'hex')
  const body = slot(0, 36, present(20, 1, tag))
  const damaged = decodePw2InventoryPacket('slot', body, view)
  body.fill(0)
  assert.deepEqual(damaged.stack, { id: 20, name: pick, count: 1, overrideOwner: null, shareTagBytes: tag.length,
    shareTagSha256: digest(tag), hasShareTag: true })
  assert.ok(Object.isFrozen(damaged) && Object.isFrozen(damaged.stack))
  for (const [window, idx] of [[-1, -1], [-2, 40], [0, 45], [32, 275]]) {
    const decoded = decodePw2InventoryPacket('slot', slot(window, idx, present(31, 3)), view)
    assert.equal(decoded.containerId, window)
    assert.equal(decoded.slot, idx)
    assert.equal(decoded.stack.overrideOwner, 'supplementaries')
    assert.equal(decoded.stack.hasShareTag, false)
    assert.equal(decoded.stack.shareTagSha256, digest(Buffer.of(0)))
  }
  const content = Buffer.concat([Buffer.of(0, 0, 46), Buffer.alloc(46), present(0x7ffffffe, 2)])
  const d = decodePw2InventoryPacket('content', content, view)
  assert.ok(Object.isFrozen(d.slots) && d.slots.every(stack => stack === null))
  assert.equal(d.carried.name, basket)
})

test('item parser fails closed on unknowns, invalid windows and malformed or extra bytes', () => {
  assert.throws(() => decodePw2InventoryPacket('slot', Buffer.of(0), { ...view }), /bound/)
  for (const bytes of [Buffer.of(2), present(0), present(120), present(20, 0), present(20, 128),
    present(20, 1, Buffer.of(10, 0, 0)), present(20, 1, Buffer.of(8, 0, 0)),
    present(20, 1, Buffer.of(10, 0, 1, 65, 0)), Buffer.of(0, 0), Buffer.of(1, 0x80, 0, 1, 0)]) {
    assert.throws(() => decodePw2InventoryPacket('slot', slot(0, 36, bytes), view))
  }
  for (const [window, idx] of [[-1, 0], [-2, 41], [0, 46], [1, -1], [-3, 0]]) {
    assert.throws(() => decodePw2InventoryPacket('slot', slot(window, idx, Buffer.of(0)), view))
  }
  assert.throws(() => decodePw2InventoryPacket('content', Buffer.of(0, 0, 0, 0), view), /size/)
  assert.throws(() => decodePw2InventoryPacket('slot', Buffer.alloc(1024 * 1024 + 1), view), /length/)
})

test('live item catalog rejects counterfeit names, duplicate IDs, and additional remaps', () => {
  const counterfeit = snapshot()
  assert.throws(() => installPw2LiveItems(counterfeit), /name set differs/)
  counterfeit.entries.set('test:item_4', counterfeit.entries.get('test:item_5'))
  assert.throws(() => installPw2LiveItems(counterfeit), /duplicate PW2 live item ID/)
  assert.throws(() => installPw2LiveItems({ ...counterfeit, blocked: [1] }), /shape/)
  assert.throws(() => installPw2LiveItems({ ...counterfeit, aliases: new Map() }), /basket alias/)
  assert.throws(() => installPw2LiveItems({ ...counterfeit, overrides: new Map() }), /owner/)
})

const dir = process.env.OMNI_PW2_ITEM_INVENTORY_DIR ?? process.env.OMNI_PW2_INVENTORY_DIR
test('original stock item authority, remaps, all ten JVM packets and 56 native item positions', { skip: !dir }, () => {
  const read = file => readFileSync(join(dir, file))
  const { readSnapshot } = require('../fml3')
  let stock
  for (let i = 1; i <= 28; i++) {
    const r = new Reader(read('forge-registry-' + i + '.bin'))
    assert.equal(r.count(255), 3)
    if (r.resource() !== 'minecraft:item') continue
    assert.equal(r.bool(), true)
    stock = readSnapshot(r)
    r.finish()
    break
  }
  const actual = makePw2ItemInventoryInstaller(read('item-authority.tsv'))(stock)
  const manifest = read('stock-inventory.tsv')
  const keys = ['content', 'empty', 'cursor', 'modded', 'damaged', 'basket', 'shulker', 'potion-vanilla', 'potion-modded', 'potion-empty']
  const files = Object.fromEntries(keys.map(key => 'stock-inventory-' + key + '.bin').map(file => [file, read(file)]))
  assert.deepEqual(verifyPw2NativeInventory(actual, manifest, files), { packets: 10, slots: 56 })
  const live = installPw2LiveItems(stock)
  assert.equal(isPw2ItemInventoryView(live), false)
  assert.throws(() => verifyPw2NativeInventory(live, manifest, files), /native inventory evidence/)
  assert.deepEqual(live.resolveName(old), actual.getByName(basket))
  assert.equal(live.getByName(old), undefined)
  assert.deepEqual(live.override, actual.override)
  const entries = new Map(stock.entries)
  const was = entries.get(pick)
  entries.set(pick, 0x7ffffffe)
  const moved = installPw2LiveItems({ ...stock, entries })
  assert.deepEqual(moved.getById(0x7ffffffe), { name: pick, id: 0x7ffffffe })
  assert.equal(moved.getById(was), undefined)
  assert.deepEqual(live.getById(was), actual.getByName(pick))
  entries.clear()
  assert.equal(moved.getByName(pick).id, 0x7ffffffe)
  const short = Buffer.from(manifest.toString().split('\n').filter(line => !line.startsWith('damaged\t')).join('\n'))
  assert.throws(() => verifyPw2NativeInventory(actual, short, files), /Incomplete/)
  const changed = Buffer.from(manifest.toString().replace('farmersdelight:basket\t', basket + '\t'))
  assert.throws(() => verifyPw2NativeInventory(actual, changed, files), /identity/)
  const noRemaps = { ...files, 'stock-inventory-basket.bin': files['stock-inventory-shulker.bin'] }
  assert.throws(() => verifyPw2NativeInventory(actual, manifest, noRemaps))
  // Even when both inputs are changed consistently, the known native
  // damaged-item fixture cannot silently become a different metadata case.
  const original = files['stock-inventory-damaged.bin']
  const modified = Buffer.from(original)
  const prefix = Buffer.concat([Buffer.of(3, 0, 6), Buffer.from('Damage')])
  const start = modified.indexOf(prefix)
  assert.ok(start >= 3)
  modified.writeInt32BE(99, start + prefix.length)
  const tagAt = modified.indexOf(Buffer.of(10, 0, 0))
  const oldTag = original.subarray(tagAt).toString('base64')
  const newTag = modified.subarray(tagAt).toString('base64')
  const changedPair = Buffer.from(manifest.toString().split('\n').map(line => line.startsWith('damaged\t')
    ? line.replace(oldTag, newTag) : line).join('\n'))
  const pairedFiles = { ...files, 'stock-inventory-damaged.bin': modified }
  assert.throws(() => verifyPw2NativeInventory(actual, changedPair, pairedFiles), /specimen identity/)
  const damaged = decodePw2InventoryPacket('slot', files['stock-inventory-damaged.bin'], actual)
  assert.equal(damaged.stack.name, pick)
  assert.equal(damaged.stack.hasShareTag, true)
})
