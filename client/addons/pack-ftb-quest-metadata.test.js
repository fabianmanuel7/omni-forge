'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { decodePackFtbQuestGraph } = require('./pack-ftb-quest-graph')
const { readPackFtbTask, readPackFtbReward } = require('./pack-ftb-quest-task-wire')

const leaves = { readTask: readPackFtbTask, readReward: readPackFtbReward }
const meta = Buffer.from(fs.readFileSync(path.join(__dirname, 'pack-ftb-quest-metadata.hex'), 'utf8').trim(), 'hex')
const target = '7edcba9876543210'

test('original FTB Quests graph writer preserves chapter images, long link IDs and weighted reward metadata', () => {
  const graph = decodePackFtbQuestGraph(meta, leaves)
  assert.deepEqual(graph.count, { chapters: 1, quests: 1, tasks: 0, rewards: 0, links: 1, tables: 1, groups: 1 })
  const chapter = graph.groups[0].chapters[0]
  assert.equal(chapter.quests[0].id, target)
  assert.equal(chapter.data.autoFocusId, target)
  assert.deepEqual(chapter.data.images, [{
    x: -1.25, y: 3.5, width: 2.5, height: 1.75, rotation: 11.25, image: 'minecraft:textures/item/apple.png',
    color: 0x2a4c6e, alpha: 177, order: -2, hover: ['Metadata only', 'Probe →'], click: 'https://example.invalid/metadata',
    editorsOnly: true, alignToCorner: true, dependency: target
  }])
  assert.deepEqual(chapter.links[0].data, {
    title: 'Across chapters', icon: null, tags: [], disableToast: false, target, x: 3.25, y: -2.5, size: 1.75, shape: 'hexagon'
  })
  const table = graph.rewardTables[0].data
  assert.equal(table.filename, 'probe_rewards')
  assert.equal(table.emptyWeight, 0.125)
  assert.equal(table.lootSize, 3)
  assert.equal(table.flags, 15)
  assert.deepEqual(table.weightedRewards.map(row => [row.type, row.data.xp, row.weight]),
    [['ftbquests:xp', 27, 1.75], ['ftbquests:xp', 10, 0.375]])
  assert.deepEqual(table.lootCrate, { id: 'fixture_crate', itemName: 'Parcel', color: 0xccaa44, glow: true,
    drops: { passive: 1, monster: 9, boss: 41 } })
  assert.equal(table.lootTable, 'minecraft:chests/simple_dungeon')
  assert.throws(() => decodePackFtbQuestGraph(meta.subarray(0, -1), leaves))
  assert.throws(() => decodePackFtbQuestGraph(Buffer.concat([meta, Buffer.alloc(1)]), leaves), /trailing/)
})

test('strict full decode of private local exact pack capture', { skip: !process.env.OMNI_FTB_QUEST_CAPTURE }, () => {
  const graph = decodePackFtbQuestGraph(fs.readFileSync(process.env.OMNI_FTB_QUEST_CAPTURE), leaves)
  assert.deepEqual(graph.count, { chapters: 16, quests: 606, tasks: 1056, rewards: 861, links: 0, tables: 0, groups: 4 })
  assert.equal(graph.groups.flatMap(g => g.chapters).reduce((count, c) => count + c.data.images.length, 0), 0)
})
