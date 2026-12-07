'use strict'

const assert = require('node:assert/strict')
const { readFileSync, statSync } = require('node:fs')
const { delimiter, join } = require('node:path')
const { test } = require('node:test')
const { Reader } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { BLOCKS, ITEMS, projectPw2BlockItemRemaps } = require('./pw2-block-item-remaps')

const old = 'farmersdelight:basket'
const basket = 'farmersdelight:bamboo_basket'
const shell = 'minecraft:shulker_shell'
const counts = { [BLOCKS]: 14696, [ITEMS]: 17064 }

function sample (name, ids = {}) {
  const basketId = ids.basket ?? (name === BLOCKS ? 10794 : 13112)
  const shellId = ids.shell ?? 1118
  const rows = new Map([['minecraft:air', 0], [basket, basketId]])
  if (name === ITEMS) rows.set(shell, shellId)
  // Fill synthetic non-projected entries without claiming their semantics.
  for (let id = 1; rows.size < counts[name]; id++) {
    if (id !== basketId && (name !== ITEMS || id !== shellId)) rows.set('sample:id_' + id, id)
  }
  return {
    entries: rows,
    aliases: new Map([[old, basket]]),
    overrides: new Map(name === ITEMS ? [[shell, 'supplementaries']] : []),
    blocked: []
  }
}

test('old basket resolves to one canonical name/ID in each independent namespace', () => {
  const block = sample(BLOCKS)
  const item = sample(ITEMS)
  const blockProjection = projectPw2BlockItemRemaps(BLOCKS, block)
  const itemProjection = projectPw2BlockItemRemaps(ITEMS, item)
  assert.equal(blockProjection.registry, BLOCKS)
  assert.equal(itemProjection.registry, ITEMS)
  assert.deepEqual(blockProjection.alias, { oldName: old, canonicalName: basket, canonicalId: 10794 })
  assert.deepEqual(itemProjection.alias, { oldName: old, canonicalName: basket, canonicalId: 13112 })
  assert.equal(blockProjection.override, null)
  assert.deepEqual(itemProjection.override, { canonicalName: shell, canonicalId: 1118, owner: 'supplementaries' })
  assert.equal(itemProjection.behaviorApplied, false)
  assert.ok(!block.entries.has(old) && !item.entries.has(old))
  assert.ok(!item.entries.has('supplementaries:shulker_shell'))
})

test('only small immutable metadata survives, and IDs are read from this session', () => {
  const block = sample(BLOCKS, { basket: 211001 })
  const item = sample(ITEMS, { basket: 177001, shell: 290005 })
  const blockProjection = projectPw2BlockItemRemaps(BLOCKS, block)
  const itemProjection = projectPw2BlockItemRemaps(ITEMS, item)
  block.entries.clear()
  item.entries.clear()
  item.aliases.clear()
  item.overrides.clear()
  assert.equal(blockProjection.alias.canonicalId, 211001)
  assert.equal(itemProjection.alias.canonicalId, 177001)
  assert.equal(itemProjection.override.canonicalId, 290005)
  assert.ok(Object.isFrozen(itemProjection))
  assert.ok(Object.isFrozen(itemProjection.alias))
  assert.ok(Object.isFrozen(itemProjection.override))
  assert.ok(!Object.hasOwn(itemProjection, 'entries'))
})

test('rejects other registries, missing rows, alias shadowing, blocked IDs and changed owner', () => {
  assert.throws(() => projectPw2BlockItemRemaps('minecraft:fluid', sample(BLOCKS)), /snapshot shape/)
  assert.throws(() => projectPw2BlockItemRemaps(BLOCKS, null), /snapshot shape/)
  for (const [name, alter, pattern] of [
    [BLOCKS, s => { s.entries.delete(basket) }, /snapshot shape/],
    [BLOCKS, s => { s.entries.delete(basket); s.entries.set('sample:target_missing', 1) }, /basket target ID/],
    [BLOCKS, s => { s.aliases.set(old, old) }, /basket alias/],
    [BLOCKS, s => { s.aliases.set(basket, old) }, /basket alias/],
    [BLOCKS, s => { s.entries.delete('sample:id_1'); s.entries.set(old, 1) }, /basket alias/],
    [BLOCKS, s => { s.blocked.push(1900) }, /snapshot shape/],
    [ITEMS, s => { s.blocked.push(1118) }, /snapshot shape/],
    [ITEMS, s => { s.overrides.delete(shell) }, /override owner/],
    [ITEMS, s => { s.overrides.set(shell, 'minecraft') }, /override owner/],
    [BLOCKS, s => { s.overrides.set(basket, 'farmersdelight') }, /override owner/],
    [ITEMS, s => { s.entries.set(shell, -1) }, /shulker shell ID/],
    [ITEMS, s => { s.entries.set(shell, s.entries.get(basket)) }, /shulker shell ID/],
    [ITEMS, s => { s.entries.set('sample:id_1', s.entries.get(shell)) }, /Repeated PW2/],
    [BLOCKS, s => { s.entries.set('sample:id_1', s.entries.get(basket)) }, /Repeated PW2/]
  ]) {
    const data = sample(name)
    alter(data)
    assert.throws(() => projectPw2BlockItemRemaps(name, data), pattern)
  }
})

const nativeDirs = (process.env.OMNI_PW2_REMAP_FRAME_DIRS || '').split(delimiter).filter(Boolean)
test('original stock Forge block/item writer frames', { skip: !nativeDirs.length }, () => {
  for (const dir of nativeDirs) {
    const tested = new Map()
    for (let i = 1; i <= 28; i++) {
      const frame = join(dir, 'forge-registry-' + i + '.bin')
      assert.ok(statSync(frame).size <= 1024 * 1024)
      const reader = new Reader(readFileSync(frame))
      assert.equal(reader.count(255), 3)
      const name = reader.resource()
      if (name !== BLOCKS && name !== ITEMS) continue
      assert.ok(!tested.has(name))
      assert.equal(reader.bool(), true)
      const native = readSnapshot(reader)
      const projected = projectPw2BlockItemRemaps(name, native)
      assert.equal(projected.alias.canonicalId, native.entries.get(basket))
      assert.equal(projected.observedEntries, counts[name])
      assert.equal(projected.behaviorApplied, false)
      if (name === ITEMS) assert.equal(projected.override.canonicalId, native.entries.get(shell))
      tested.set(name, projected)
    }
    assert.equal(tested.size, 2)
    assert.ok(tested.has(BLOCKS) && tested.has(ITEMS))

    let objects
    try { objects = readFileSync(join(dir, 'forge-block-item-objects.tsv'), 'ascii') } catch (error) {
      if (error.code !== 'ENOENT') throw error
      continue
    }
    // Forge getRaw follows the alias to the same object; public getID by
    // the old key does not and falls back to air (ID 0), not another ID.
    assert.equal(objects, [
      'registry\talias_same_object\talias_direct_lookup_id\tcanonical_id',
      BLOCKS + '\ttrue\t0\t' + tested.get(BLOCKS).alias.canonicalId,
      ITEMS + '\ttrue\t0\t' + tested.get(ITEMS).alias.canonicalId,
      'override_class\tnet.mehvahdjukaar.supplementaries.common.items.forge.ShulkerShellItem',
      ''
    ].join('\n'))
  }
})
