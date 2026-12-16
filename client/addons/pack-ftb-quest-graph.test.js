'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { Reader, integer, str } = require('../codecs')
const { FTB_QUEST_GRAPH_ID, decodePackFtbQuestGraph, readPackFtbQuestGraph } = require('./pack-ftb-quest-graph')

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

// Entity Vis 1.13.0 writes all fields, even when disabled. Its common Task
// section precedes the subtype; ObservationTask and KillTask also add tails.
const vis = (entity = '', mode = 0) => cat(b(entity ? 1 : 0), str(entity), f32(1.5), f32(0), f32(0), f32(-35),
  b(mode, 1, 2, 3, 0), zz, b(1), f32(2), zz, b(0), zz)
const inactive = vis()
const shown = vis('wan_ancient_beasts:walker')
const imageEnd = chapter.indexOf(image) + image.length
const rewardHeader = b(0, 0, 1, 1, 0)
function pw2 ({ task = 'observation', taskBody = cat(b(10, 5), str('minecraft:bee'), shown),
  reward = 'xp_levels', rewardBody = b(22), imageVis = shown, scale = 1.25 } = {}) {
  return cat(b(1), str('ftbquests:' + task), b(5, 1), str('ftbquests:' + reward), b(9), roots,
    b(0, 0, 1), id(2), b(1), id(3), b(1, 5), id(4), b(1, 9), id(5), b(0),
    chapter.subarray(0, imageEnd), imageVis, chapter.subarray(imageEnd),
    quest, f32(scale), inactive, checked, inactive, taskBody, rewardHeader, rewardBody)
}
const readPw2 = opts => decodePackFtbQuestGraph(pw2(opts), { entityVis: true }).groups[0].chapters[0]

test('PW2 opt-in graph decodes distinct chapter, quest, common task and subtype visibility settings', () => {
  const chapter = readPw2()
  assert.equal(chapter.data.images[0].visibility.entity, 'wan_ancient_beasts:walker')
  const quest = chapter.quests[0]
  assert.equal(quest.data.questVisSize, 1.25)
  assert.equal(quest.data.visibility.enabled, false)
  const task = quest.tasks[0].data
  assert.equal(task.visibility.entity, '')
  assert.equal(task.timer, '10')
  assert.equal(task.observeType, 5)
  assert.equal(task.toObserve, 'minecraft:bee')
  assert.equal(task.observationVisibility.rotation, -35)
  assert.equal(quest.rewards[0].data.xpLevels, 22)
  const kill = readPw2({ task: 'kill', taskBody: cat(str('minecraft:zombie'), b(4, 1), shown) })
    .quests[0].tasks[0].data
  assert.equal(kill.useTag, true)
  assert.equal(kill.killVisibility.enabled, true)
  const dim = readPw2({ task: 'dimension', taskBody: str('minecraft:the_end') })
  assert.equal(dim.quests[0].tasks[0].data.dimension, 'minecraft:the_end')
  assert.throws(() => decodePackFtbQuestGraph(pw2()))
  assert.throws(() => decodePackFtbQuestGraph(fixture(), { entityVis: true }))
  assert.throws(() => readPw2({ imageVis: vis('invalid key') }), /Entity Vis resource/)
  assert.throws(() => readPw2({ imageVis: vis('', 3) }), /VarInt/)
  assert.throws(() => readPw2({ scale: NaN }), /Nonfinite/)
  assert.throws(() => readPw2({ taskBody: cat(b(10, 7), zz, shown) }), /VarInt/)
})

test('PW2 random and inherited loot rewards use exact table IDs or bounded inline tables', () => {
  const noTable = readPw2({ reward: 'random', rewardBody: id(0) }).quests[0].rewards[0].data
  assert.equal(noTable.table, '0000000000000000')
  assert.throws(() => readPw2({ reward: 'loot', rewardBody: id(3) }), /Unmapped FTB reward table/)
  const start = cat(Buffer.alloc(8, 255), b(0), str('local'), f32(0.25), b(1, 0))
  let rewardBody = cat(start, b(0))
  const inline = readPw2({ reward: 'loot', rewardBody }).quests[0].rewards[0].data.inline
  assert.equal(inline.filename, 'local')
  assert.equal(inline.weightedRewards.length, 0)
  for (let i = 0; i < 12; i++) rewardBody = cat(start, b(1, 9), rewardHeader, rewardBody, f32(1))
  assert.throws(() => readPw2({ reward: 'random', rewardBody }), /nesting/)
})

const pw2Frame = process.env.OMNI_PW2_FTB_GRAPH_FRAME
if (pw2Frame) test('stock PW2 9.3.0 sync_quests frame is fully decoded without retaining personal data', () => {
  const reader = new Reader(fs.readFileSync(pw2Frame))
  assert.equal(reader.resource(), FTB_QUEST_GRAPH_ID)
  const graph = readPackFtbQuestGraph(reader, { entityVis: true })
  reader.finish()
  assert.deepEqual(graph.count, { groups: 6, chapters: 17, quests: 153, tasks: 162, rewards: 151, links: 0, tables: 2 })
  assert.equal(graph.groups.flatMap(g => g.chapters).flatMap(c => c.data.images).length, 44)
})
