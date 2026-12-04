'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { integer, str } = require('../codecs')
const { decodePackFtbQuestGraph } = require('./pack-ftb-quest-graph')

const b = (...v) => Buffer.from(v)
const cat = (...parts) => Buffer.concat(parts)
const id = n => { const out = Buffer.alloc(8); out.writeBigUInt64BE(BigInt(n)); return out }
const f64 = n => { const out = Buffer.alloc(8); out.writeDoubleBE(n); return out }
const f32 = n => { const out = Buffer.alloc(4); out.writeFloatBE(n); return out }
const i32 = n => { const out = Buffer.alloc(4); out.writeInt32BE(n); return out }
const zz = str('')
const object = cat(b(1), str('Local title'), b(0))
const checked = cat(b(0, 0), b(1)) // QuestObjectBase flags, disable-toast, Task.optional
const roots = cat(object,
  b(1, 8, 0, 0), // has one FTB item type (ID 8, two absent compounds)
  b(5, 0, 0, 0), str('circle'), b(0, 0, 1, 2, 3, 0), f64(2), b(0), zz, b(2, 5, 1, 0, 0))
const reward = b(0, 0, 1, 1, 0, 22) // Base flags, team, autoclaim, booleans, XP
const image = cat(f64(0), f64(1), f64(2), f64(3), f64(4), str('test:icon'),
  i32(0x112233), i32(200), i32(2), b(1), str('Tooltip'), zz, b(0, 1), id(3))
const chapter = cat(object, str('chapter_one'), b(0), zz, f64(1), b(1), image, i32(-1), b(0), integer(256), id(3))
const quest = cat(object, integer(262144 | 24576 | 131072 | 512 | 2 | 1), b(0, 1, 2, 1), str('Subtitle'),
  f64(1), f64(2), str('circle'), b(1), str('Details'), b(0, 0, 1), id(2), f64(0.75), b(5, 0, 0), i32(99))
const link = cat(object, id(3), f64(3), f64(4), f64(2), zz)
const table = cat(b(0), str('example_table'), f32(0.5), b(2, 12, 1, 9), reward, f32(3), zz, str('sample'),
  i32(0xffffff), b(1, 1, 2, 3), str('test:loot'))

function fixture ({ unknown = false, duplicate = false, absent = false } = {}) {
  const type = unknown ? 'ftbquests:unsupported_fixture' : 'ftbquests:checkmark'
  return cat(b(1), str(type), b(5, 1), str('ftbquests:xp'), b(9), roots,
    b(1), id(7), b(1), id(1), b(0), // one table, one nondefault group; implicit default empty
    b(1), id(2), b(1), id(duplicate ? 2 : 3), b(1, absent ? 4 : 5), id(4), b(1, 9), id(5), b(1), id(6),
    table, object, chapter, quest, checked, reward, link)
}

test('real two-pass framing keeps typed leaves, chapter icon, weighted table and links in correct order', () => {
  const graph = decodePackFtbQuestGraph(fixture())
  assert.deepEqual(graph.count, { groups: 2, chapters: 1, quests: 1, tasks: 1, rewards: 1, links: 1, tables: 1 })
  assert.equal(graph.root.emergencyItems[0].itemId, 8)
  const found = graph.groups[1].chapters[0]
  assert.equal(found.data.images[0].dependency, '0000000000000003')
  assert.equal(found.links[0].data.target, '0000000000000003')
  assert.equal(found.quests[0].data.repeatCooldown, 99)
  assert.equal(found.quests[0].data.iconScale, 0.75)
  assert.equal(found.quests[0].tasks[0].data.optionalTask, true)
  assert.equal(found.quests[0].rewards[0].data.xp, 22)
  assert.equal(graph.rewardTables[0].data.weightedRewards[0].weight, 3)
  assert.equal(graph.rewardTables[0].data.lootCrate.itemName, 'sample')
  assert.equal(graph.rewardTables[0].data.lootTable, 'test:loot')
})

test('unknown attached subtypes and malformed directories do not proceed', () => {
  assert.throws(() => decodePackFtbQuestGraph(fixture({ unknown: true })), /Unsupported FTB quest task/)
  assert.throws(() => decodePackFtbQuestGraph(fixture({ absent: true })), /Unmapped FTB Quests node type/)
  assert.throws(() => decodePackFtbQuestGraph(fixture({ duplicate: true })), /repeated FTB Quests graph ID/)
  assert.throws(() => decodePackFtbQuestGraph(fixture(), { readTask: () => ({}) }), /not decoded/)
})

test('bounds and exact consumption protect typed graph decoding', () => {
  const payload = fixture()
  assert.throws(() => decodePackFtbQuestGraph(payload.subarray(0, payload.length - 4)), /Unexpected end/)
  assert.throws(() => decodePackFtbQuestGraph(cat(payload, b(0))), /Unexpected trailing/)
  assert.throws(() => decodePackFtbQuestGraph(integer(1025)), /Invalid VarInt/)
})

const privateLocalPacket = process.env.OMNI_FTB_QUEST_GRAPH_LOCAL_FIXTURE
test('real Java Forge Confirmación v19 packet is fully decoded', { skip: !privateLocalPacket }, () => {
  const payload = fs.readFileSync(privateLocalPacket)
  assert.equal(payload.length, 370985)
  const graph = decodePackFtbQuestGraph(payload)
  assert.deepEqual(graph.count, { groups: 4, chapters: 16, quests: 606, tasks: 1056, rewards: 861, links: 0, tables: 0 })
  assert.equal(graph.taskTypes.size, 16)
  assert.equal(graph.rewardTypes.size, 13)
  assert.throws(() => decodePackFtbQuestGraph(cat(payload, b(0))), /Unexpected trailing/)
})
