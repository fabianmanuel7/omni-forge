'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { compare, snapshotBoot, targets } = require('./pw2-compare-registry-boots')

const snap = (entries, aliases = []) => ({
  entries: new Map(entries), aliases: new Map(aliases), overrides: new Map(), blocked: []
})
test('boot comparison ignores insertion order but distinguishes an ID drift from a name/remap change', () => {
  const reg = ['example:one', 'example:two']
  const alias = [['example:old', reg[1]]]
  const a = new Map(targets.map(name => [name, snap([[reg[0], 1], [reg[1], 2]], alias)]))
  const b = new Map(targets.map(name => [name, snap([[reg[1], 2], [reg[0], 1]], alias)]))
  b.set('minecraft:block', snap([[reg[1], 1], [reg[0], 2]], alias))
  b.set('minecraft:item', snap([[reg[1], 2], ['example:three', 1]], []))
  const rows = compare(a, b)
  assert.equal(rows[0].sameNames, true)
  assert.equal(rows[0].renumbered, 2)
  assert.equal(rows[0].sameRemaps, true)
  assert.equal(rows[1].sameNames, false)
  assert.equal(rows[1].commonEntries, 1)
  assert.equal(rows[1].sameRemaps, false)
  assert.equal(rows[1].aliases, undefined)
  assert.equal(rows[2].renumbered, 0)
})

const first = process.env.OMNI_PW2_REMAP_FRAMES_A
const second = process.env.OMNI_PW2_REMAP_FRAMES_B
test('both genuine stock boots contain the same four registry name sets and exact remaps', { skip: !(first && second) }, () => {
  const report = compare(snapshotBoot(first), snapshotBoot(second))
  assert.equal(report.length, 4)
  for (const row of report) {
    assert.ok(row.sameNames, row.name)
    assert.ok(row.sameRemaps, row.name)
  }
})
