'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { integer } = require('../codecs')
const { decodePw2DisenchantingItems: decode } = require('./pw2-disenchanting-items')

const HEADER = Buffer.from('0200000003', 'hex')
const EMPTY = Buffer.of(0)
const directory = process.env.OMNI_PW2_DISENCHANT_ITEMS_DIR
const rows = [{ id: 31, name: 'minecraft:iron_pickaxe' }, { id: 128, name: 'create:andesite_alloy' }]
function registry (rows) {
  return { registry: 'minecraft:item', getById: id => rows.find(x => x.id === id), getByName: name => rows.find(x => x.name === name) }
}
const items = registry(rows)
function position (x, y, z) {
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE((BigInt.asUintN(26, BigInt(x)) << 38n) | (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y)))
  return buf
}
function stack (id, count, nbt = '00') { return Buffer.concat([Buffer.of(1), integer(id), Buffer.of(count), Buffer.from(nbt, 'hex')]) }
function frame (slots, x = 0, y = 0, z = 0) { return Buffer.concat([HEADER, ...slots, position(x, y, z)]) }

test('three independently decoded ordered stacks, signed packed BlockPos, immutable complete share tag', () => {
  const tag = '0a0000030001780000002a00'
  const pkt = frame([stack(31, 1, tag), EMPTY, stack(128, 3)], -33554432, -64, 33554431)
  const out = decode(pkt, items)
  pkt.fill(0)
  assert.deepEqual(out.pos, { x: -33554432, y: -64, z: 33554431 })
  assert.deepEqual(out.slots, [{ itemId: 31, name: 'minecraft:iron_pickaxe', count: 1, shareTagHex: tag }, null,
    { itemId: 128, name: 'create:andesite_alloy', count: 3, shareTagHex: null }])
  for (const o of [out, out.pos, out.slots, out.slots[0]]) assert.ok(Object.isFrozen(o))
  const empty = decode(frame([EMPTY, EMPTY, EMPTY], 33554431, 2047, -33554432))
  assert.deepEqual(empty.pos, { x: 33554431, y: 2047, z: -33554432 })
  assert.deepEqual(empty.slots, [null, null, null])
})

test('strict ID, original three slots, item registry roundtrip, signed counts, NBT and exact framing', () => {
  const base = frame([stack(31, 1), EMPTY, EMPTY])
  for (const bad of [null, Buffer.alloc(65537), Buffer.from(base).fill(1, 0, 1), Buffer.from(base).fill(2, 4, 5),
    Buffer.from(base).fill(255, 1, 5), Buffer.from(base).fill(2, 5, 6), Buffer.from(base).fill(0, 7, 8),
    Buffer.concat([base, EMPTY]), frame([stack(31, 1, '0a00017800'), EMPTY, EMPTY]),
    frame([stack(31, 1, '0a00000d00017800'), EMPTY, EMPTY]),
    frame([stack(31, 1, '0a00000700016100004000' + '00'.repeat(16384) + '00'), EMPTY, EMPTY]),
    frame([Buffer.from('019f000100', 'hex'), EMPTY, EMPTY]), frame([stack(655, 1), EMPTY, EMPTY])]) {
    assert.throws(() => decode(bad, items))
  }
  for (let n = 0; n < base.length; n++) assert.throws(() => decode(base.subarray(0, n), items))
  for (const bad of [null, { ...items, registry: 'minecraft:block' }, { ...items, getByName: () => ({ id: 123, name: rows[0].name }) },
    { ...items, getById: () => ({ id: 31, name: 'minecraft:air' }) }]) assert.throws(() => decode(base, bad))
})

test('stock registered ID2 writer, reader, isolated table inventory and JS cross-read the same three original frames',
  { skip: !directory }, () => {
    const manifest = readFileSync(join(directory, 'disenchanting-items-native.tsv'), 'ascii').trimEnd().split('\n')
    assert.equal(manifest.shift(), 'case\tbytes\tsha256\titem0\titem1\titem2')
    assert.equal(manifest.length, 3)
    const known = [
      [null, null, null],
      [{ name: 'minecraft:iron_pickaxe', count: 1 }, { name: 'create:andesite_alloy', count: 3 }, null],
      [null, null, { name: 'minecraft:book', count: 2 }]
    ]
    const table = readFileSync(join(directory, 'item-authority.tsv'), 'ascii').trimEnd().split('\n')
    assert.equal(table.shift(), 'name\tid')
    const byId = new Map(); const byName = new Map()
    for (const row of table) { const [name, str] = row.split('\t'); const id = Number(str); byName.set(name, { name, id }); byId.set(id, { name, id }) }
    assert.equal(byId.size, 17064); assert.equal(byName.size, 17064)
    const view = { registry: 'minecraft:item', getById: id => byId.get(id), getByName: n => byName.get(n) }
    for (const [i, line] of manifest.entries()) {
      const [title, length, hash, ...cols] = line.split('\t')
      assert.equal(title, ['empty', 'mixed', 'clear'][i])
      const buf = readFileSync(join(directory, 'disenchanting-items-' + title + '.bin'))
      assert.equal(String(buf.length), length); assert.equal(createHash('sha256').update(buf).digest('hex'), hash)
      const { slots, pos } = decode(buf, view)
      assert.deepEqual(pos, { x: -33554432, y: -64, z: 33554431 })
      assert.deepEqual(slots.map(s => s && ({ name: s.name, count: s.count })), known[i])
      assert.deepEqual(slots.map(s => s ? s.name + '=' + s.itemId + 'x' + s.count : '-'), cols)
      if (i === 1) {
        const { parseUncompressed } = require('prismarine-nbt')
        const pick = parseUncompressed(Buffer.from(slots[0].shareTagHex, 'hex'), 'big')
        assert.equal(JSON.parse(pick.value.display.value.Name.value).text, 'PW2 test')
      }
    }
  })
