'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readdirSync, readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer, str } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { readForgeSlot } = require('./create-recipes')
const { MAX_BAGUS_ITEM_DIALOG_BYTES, MAX_BAGUS_ITEM_DIALOG_NBT_BYTES, decodePw2BagusItemDialog } =
  require('./pw2-bagus-item-dialog')

const itemRegistry = (entries, registry = 'minecraft:item') => {
  const ids = new Map(entries.map(([name, id]) => [id, { name, id }]))
  return { registry, getById: id => ids.get(id) }
}
const title = 'Fósil'
const frame = (stack, text = title) => Buffer.concat([Buffer.from([6]), str(text), stack])
const nbt = Buffer.from('0a0000080004746573740003666f7300', 'hex')
const stack = (numericId, count = 1, tag = nbt) => Buffer.concat([Buffer.from([1]), integer(numericId), Buffer.from([count]), tag])
const sessionItem = 'create:andesite_alloy'

test('Bagus Lib item dialog projects verified item names from the current session and retains no NBT body', () => {
  assert.deepEqual(decodePw2BagusItemDialog(frame(Buffer.from([0]))), { id: 6, kind: 'item-dialog', text: title, stack: null })
  for (const id of [140, 17251]) {
    const current = itemRegistry([[sessionItem, id]])
    const decoded = decodePw2BagusItemDialog(frame(stack(id, 3)), current)
    assert.deepEqual(decoded, {
      id: 6, kind: 'item-dialog', text: title, stack: { itemId: id, item: sessionItem, count: 3, nbtBytes: nbt.length }
    })
    assert.ok(Object.isFrozen(decoded) && Object.isFrozen(decoded.stack))
  }
  assert.equal(decodePw2BagusItemDialog(frame(stack(18, 3, Buffer.from([0]))), itemRegistry([[sessionItem, 18]])).stack.nbtBytes, 0)
})

test('Bagus Lib item dialog rejects missing registries and absent or malformed item rows', () => {
  const wire = frame(stack(140))
  assert.throws(() => decodePw2BagusItemDialog(wire), /Missing.*registry/)
  assert.throws(() => decodePw2BagusItemDialog(wire, itemRegistry([[sessionItem, 140]], 'minecraft:block')), /Missing.*registry/)
  for (const entries of [[[sessionItem, 141]], [['AIR', 140]], [['minecraft:air', 140]], [['minecraft:air\n', 140]]]) {
    assert.throws(() => decodePw2BagusItemDialog(wire, itemRegistry(entries)), /Unknown.*item ID/)
  }
  assert.throws(() => decodePw2BagusItemDialog(wire, {
    registry: 'minecraft:item', getById: () => ({ id: 141, name: sessionItem })
  }), /Unknown.*item ID/)
})

test('Bagus Lib item dialog rejects invalid stack flags, VarInt, count, NBT, truncation and trailing bytes', () => {
  const registry = itemRegistry([[sessionItem, 140]])
  const wire = frame(stack(140))
  for (let length = 0; length < wire.length; length++) {
    assert.throws(() => decodePw2BagusItemDialog(wire.subarray(0, length), registry))
  }
  for (const [raw, pattern] of [
    [frame(Buffer.from([2])), /boolean/],
    [frame(Buffer.from([1, 0x8c, 0, 1, 0])), /VarInt/],
    [frame(stack(140, 0)), /count/],
    [frame(stack(140, 0x80)), /count/],
    [frame(stack(140, 1, Buffer.from([1, 0, 0]))), /compound/],
    [frame(stack(140, 1, Buffer.from('0a0000090000000000000100', 'hex'))), /list/],
    [Buffer.concat([wire, Buffer.from([0])]), /trailing/],
    [Buffer.from([7]), /discriminator/],
    [Buffer.alloc(MAX_BAGUS_ITEM_DIALOG_BYTES + 1), /length/]
  ]) {
    assert.throws(() => decodePw2BagusItemDialog(raw, registry), pattern)
  }
  let lookups = 0
  const watchedRegistry = { registry: 'minecraft:item', getById: () => { lookups++ } }
  assert.throws(() => decodePw2BagusItemDialog(Buffer.concat([wire, Buffer.from([0])]), watchedRegistry), /trailing/)
  assert.equal(lookups, 0)
  const oversized = Buffer.alloc(MAX_BAGUS_ITEM_DIALOG_NBT_BYTES + 10)
  oversized.writeUInt8(10, 0) // root compound with empty name
  oversized.writeUInt8(7, 3) // byte array with empty child name
  oversized.writeInt32BE(MAX_BAGUS_ITEM_DIALOG_NBT_BYTES - 1, 6)
  assert.throws(() => decodePw2BagusItemDialog(frame(stack(140, 1, oversized)), registry), /Oversized.*NBT/)
})

function itemSnapshot (dir) {
  const files = readdirSync(dir).filter(name => /^forge-registry-\d+\.bin$/.test(name))
  assert.equal(files.length, 28)
  let observed = null
  for (const name of files) {
    const file = join(dir, name)
    assert.ok(statSync(file).size <= 1024 * 1024)
    const reader = new Reader(readFileSync(file))
    assert.equal(reader.count(255), 3)
    if (reader.resource() !== 'minecraft:item') continue
    assert.equal(observed, null)
    assert.equal(reader.bool(), true)
    observed = readSnapshot(reader).entries
  }
  assert.ok(observed instanceof Map)
  assert.equal(observed.size, 17064)
  return observed
}

const native = process.env.OMNI_PW2_BAGUS_ITEM_DIALOG_DIR
test('stock Bagus Lib item dialogs use same-boot Forge registry IDs and named ItemStack NBT',
  { skip: !native }, () => {
    const { parseUncompressed } = require('prismarine-nbt')
    const entries = itemSnapshot(native)
    const pickaxe = 'minecraft:iron_pickaxe'
    const needed = [pickaxe, sessionItem].map(name => [name, entries.get(name)])
    assert.ok(needed.every(([, n]) => Number.isInteger(n) && n > 0))
    const registry = itemRegistry(needed)
    for (const [sample, text, name, count] of [
      ['empty', 'Empty', null, 0], ['vanilla-nbt', 'Pickaxe', pickaxe, 1], ['mod-item', 'Alloy', sessionItem, 3]
    ]) {
      const file = join(native, 'bagus-item-dialog-' + sample + '.bin')
      const stats = statSync(file)
      assert.ok(stats.isFile() && stats.size > 0 && stats.size <= MAX_BAGUS_ITEM_DIALOG_BYTES)
      const original = readFileSync(file)
      const decoded = decodePw2BagusItemDialog(original, registry)
      assert.equal(decoded.text, text)
      if (name === null) {
        assert.equal(decoded.stack, null)
        continue
      }
      assert.equal(decoded.stack.item, name)
      assert.equal(decoded.stack.itemId, entries.get(name))
      assert.equal(decoded.stack.count, count)
      assert.throws(() => decodePw2BagusItemDialog(original, itemRegistry([])), /Unknown.*item ID/)
      if (sample === 'vanilla-nbt') {
        const reader = new Reader(original)
        assert.equal(reader.byte(), 6)
        assert.equal(reader.string(), text)
        const { value: { nbt: actual } } = readForgeSlot(original, reader.pos)
        assert.ok(decoded.stack.nbtBytes > 0)
        assert.equal(decoded.stack.nbtBytes, actual.length)
        const name = parseUncompressed(actual, 'big').value.display.value.Name.value
        assert.equal(JSON.parse(name).text, 'Fossil Pick')
      }
    }
  })
