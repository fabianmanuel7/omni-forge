'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer, str, list, mapPairs } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { registries } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const { decodePw2BagusItemDialog } = require('./pw2-bagus-item-dialog')
const { createPw2SnapshotBatch, stockProjectionPlan } = require('./pw2-snapshot-batch')

const ORDER = registries.map(x => x.name)
const AIR = 'minecraft:air'
const ITEM = 'minecraft:item'
const BLOCK = 'minecraft:block'
const BASKET = 'farmersdelight:bamboo_basket'
const OLD = 'farmersdelight:basket'
const SHELL = 'minecraft:shulker_shell'

const header = name => Buffer.concat([Buffer.from([3]), str(name)])
const frame = (name, entries, aliases = [], overrides = [], blocked = []) => Buffer.concat([
  header(name), Buffer.from([1]), list(entries, ([key, id]) => Buffer.concat([str(key), integer(id)])),
  mapPairs(aliases), mapPairs(overrides), list(blocked, integer)
])
function mock (name, { itemShift = 0, duplicateId = false, overrideOwner } = {}) {
  const census = registries.find(x => x.name === name).entries
  const dense = name === ITEM || name === BLOCK
  const entries = Array.from({ length: census }, (_, i) => ['test:r' + i, i])
  if (dense) {
    entries[0] = [AIR, 0]
    entries[1] = [BASKET, 1 + itemShift]
    if (name === ITEM) entries[2] = [SHELL, 2]
  }
  if (duplicateId) entries[1][1] = entries[0][1]
  return frame(name, entries, dense ? [[OLD, BASKET]] : [],
    name === ITEM ? [[SHELL, overrideOwner ?? 'supplementaries']] : [])
}

test('PW2 batch publishes only complete structural registries and detached typed lookup plans', () => {
  // The supplied observed order may differ from the earlier boot, but its
  // name set must be identical and delivery must follow the chosen order.
  const order = ORDER.toReversed()
  for (const itemShift of [0, 40000]) {
    const tx = createPw2SnapshotBatch(order)
    assert.equal(tx.getProjection, undefined)
    for (const name of order) {
      const raw = mock(name, { itemShift: name === ITEM ? itemShift : 0 })
      assert.equal(tx.stage(raw), undefined)
      raw.fill(0)
    }
    const view = tx.finish()
    assert.strictEqual(view, tx.finish())
    assert.equal(view.structuralFrames, 28)
    assert.equal(view.structuralRows, registries.reduce((n, x) => n + x.entries, 0))
    assert.equal(view.playAdmissionVerified, false)
    const item = view.getProjection(ITEM)
    assert.deepEqual(item.getById(1 + itemShift), { id: 1 + itemShift, name: BASKET })
    assert.deepEqual(item.getByName(BASKET), { id: 1 + itemShift, name: BASKET })
    assert.equal(item.getByName(OLD), undefined)
    assert.equal(item.alias.oldName, OLD)
    assert.equal(item.alias.canonicalId, 1 + itemShift)
    assert.equal(item.override.owner, 'supplementaries')
    assert.equal(item.behaviorApplied, false)
    assert.equal(view.getProjection('minecraft:fluid').count, 52)
    assert.equal(view.getProjection('forge:fluid_type').count, 25)
    const sounds = view.getProjection('minecraft:sound_event')
    assert.equal(sounds.count, 5004)
    assert.deepEqual(sounds.getById(0), { id: 0, name: 'test:r0' })
    assert.throws(() => view.getProjection(BLOCK), /no semantic projector/)
    assert.throws(() => tx.stage(mock(order[0])), /closed/)
  }
})

test('PW2 registry batch rejects unknown/double names, wrong order, bad IDs/text, absent/partial/trailing frames', () => {
  assert.throws(() => createPw2SnapshotBatch([...ORDER.slice(1), ORDER[1]]), /exact 28/)
  assert.throws(() => createPw2SnapshotBatch([...ORDER.slice(1), 'not:expected']), /exact 28/)
  assert.throws(() => createPw2SnapshotBatch(ORDER, new Map([['not:expected', () => ({})]])), /projector/)
  const first = ORDER[0]
  const normal = mock(first)
  for (const [input, pattern] of [
    [mock(ORDER[1]), /out-of-order/],
    [Buffer.concat([header(first), Buffer.alloc(1)]), /Missing PW2 Forge snapshot/],
    [normal.subarray(0, normal.length - 1), /Unexpected end/],
    [Buffer.concat([normal, Buffer.alloc(1)]), /trailing/],
    [mock(first, { duplicateId: true }), /Repeated registry numeric ID/],
    [Buffer.concat([header(first), Buffer.from([1, 0])]), /registry rows/],
    [Buffer.concat([header('\uFEFF' + first), Buffer.from([1, 0])]), /resource/],
    [Buffer.alloc(2 * 1024 * 1024 + 1), /aggregate/]
  ]) {
    const tx = createPw2SnapshotBatch(ORDER)
    assert.throws(() => tx.stage(input), pattern)
    assert.throws(() => tx.finish(), /closed/)
  }
  const tx = createPw2SnapshotBatch(ORDER)
  tx.stage(normal)
  assert.throws(() => tx.stage(normal), /out-of-order/)
  assert.throws(() => tx.finish(), /closed/)
})

test('incomplete or invalid semantic staging cannot publish the arena', () => {
  const itemFirst = [ITEM, ...ORDER.filter(x => x !== ITEM)]
  let tx = createPw2SnapshotBatch(itemFirst)
  assert.throws(() => tx.stage(mock(ITEM, { overrideOwner: 'unknown' })), /override/)
  assert.throws(() => tx.finish(), /closed/)

  tx = createPw2SnapshotBatch(itemFirst)
  tx.stage(mock(ITEM))
  assert.throws(() => tx.finish(), /Incomplete/)
  assert.throws(() => tx.stage(mock(itemFirst[1])), /closed/)

  const plan = stockProjectionPlan()
  plan.set(itemFirst[1], () => { throw Error('projector refused inputs') })
  tx = createPw2SnapshotBatch(itemFirst, plan)
  plan.clear() // no caller-side mutation alters the transaction plan
  tx.stage(mock(ITEM))
  assert.throws(() => tx.stage(mock(itemFirst[1])), /refused/)
  assert.throws(() => tx.finish(), /closed/)
})

const capture = process.env.OMNI_PW2_REGISTRY_FRAMES_DIR
test('all 28 exact original registry frames stage; native Bagus item writer resolves the same-boot item ID', { skip: !capture }, () => {
  // Preserve the registration order of this actual Forge boot, which can
  // differ from captured manifests of other boots.
  const firstPass = []
  let independentlyReadItem
  for (let i = 1; i <= 28; ++i) {
    const file = join(capture, 'forge-registry-' + i + '.bin')
    assert.ok(statSync(file).size <= 1024 * 1024)
    const r = new Reader(readFileSync(file))
    assert.equal(r.byte(), 3)
    const name = r.resource()
    firstPass.push(name)
    if (name === ITEM) {
      assert.equal(r.bool(), true)
      independentlyReadItem = readSnapshot(r).entries.get('create:andesite_alloy')
    }
  }
  const tx = createPw2SnapshotBatch(firstPass)
  for (let i = 1; i <= firstPass.length; ++i) tx.stage(readFileSync(join(capture, 'forge-registry-' + i + '.bin')))
  const result = tx.finish()
  assert.equal(result.structuralFrames, 28)
  assert.equal(result.getProjection(ITEM).count, 17064)
  assert.ok(independentlyReadItem > 0)
  assert.equal(result.getProjection(ITEM).getById(independentlyReadItem).name, 'create:andesite_alloy')
  assert.equal(result.getProjection('minecraft:fluid').count, 52)
  assert.equal(result.getProjection('forge:fluid_type').count, 25)
  assert.equal(result.getProjection('minecraft:sound_event').count, 5004)
  if (process.env.OMNI_PW2_BAGUS_ITEM_DIALOG_DIR === capture) {
    const bytes = readFileSync(join(capture, 'bagus-item-dialog-mod-item.bin'))
    assert.deepEqual(decodePw2BagusItemDialog(bytes, result.getProjection(ITEM)).stack, {
      itemId: independentlyReadItem, item: 'create:andesite_alloy', count: 3, nbtBytes: 0
    })
  }
  assert.equal(result.playAdmissionVerified, false)
})
