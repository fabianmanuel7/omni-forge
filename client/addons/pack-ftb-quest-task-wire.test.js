'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const { Reader, integer, str } = require('../codecs')
const graph = require('./pack-ftb-quest-graph')
const {
  readPackFtbTask, readPackFtbReward, readFtbQuestItemType, readFtbQuestVarLong,
  TASK_TYPES, REWARD_TYPES
} = require('./pack-ftb-quest-task-wire')

const bytes = (...values) => Buffer.concat(values)
const emptyStack = Buffer.from('ffffffff0f', 'hex')
const optionalCompound = Buffer.from('0a0000010007666978747572650100', 'hex')
const fixturePrefix = Buffer.alloc(3) // No base fields; toast enabled; mandatory task.
const rewardPrefix = Buffer.of(0, 1, 4, 0, 1) // No base fields; team true; invisible; ignore blocking.
const helpers = { readFtbQuestObject: graph.readFtbQuestObject, readFtbQuestObjectBase: graph.readFtbQuestObjectBase }

function read (decoder, type, input) {
  const cursor = new Reader(input)
  const record = decoder(cursor, 'ftbquests:' + type, helpers)
  cursor.finish()
  return record
}

test('specialized FTB stack, exact signed widths, inherited task and reward fields', () => {
  const item = read(readPackFtbTask, 'item', bytes(fixturePrefix, integer(155), integer(23), optionalCompound, Buffer.of(0), Buffer.from('8180808080808010', 'hex')))
  assert.deepEqual(item.item, { itemId: 23, tag: optionalCompound.toString('hex'), forgeCaps: null })
  assert.equal(item.count, '9007199254740993')
  assert.equal(item.onlyFromCrafting, 'true')
  assert.equal(item.consumeItems, 'false')
  assert.equal(item.matchNbt, 'default')
  assert.equal(item.weakNbtMatch, true)
  assert.equal(item.optionalTask, false)
  const itemReward = read(readPackFtbReward, 'item', bytes(rewardPrefix, emptyStack, integer(2), integer(3), Buffer.of(1)))
  assert.equal(itemReward.team, 'true')
  assert.equal(itemReward.autoClaim, 'invisible')
  assert.equal(itemReward.ignoreRewardBlocking, true)
  assert.equal(itemReward.item, null)
  assert.equal(itemReward.onlyOne, true)
  assert.equal(readFtbQuestVarLong(new Reader(Buffer.from('ffffffffffffffffff01', 'hex'))), '-1')
  assert.deepEqual(readFtbQuestItemType(new Reader(bytes(integer(7), Buffer.of(0), optionalCompound))), {
    itemId: 7, tag: null, forgeCaps: optionalCompound.toString('hex')
  })
})

test('records stage and command fields as data, rejects unknown types and malformed body', () => {
  assert.equal(TASK_TYPES.length, 10)
  assert.equal(REWARD_TYPES.length, 5)
  const stage = read(readPackFtbReward, 'decursiostage', bytes(rewardPrefix, str('fixture'), Buffer.of(1)))
  assert.equal(stage.stage, 'fixture')
  assert.equal(stage.remove, true)
  const reward = read(readPackFtbReward, 'command', bytes(rewardPrefix, str('/say offline fixture'), Buffer.of(1, 1)))
  assert.equal(reward.command, '/say offline fixture')
  assert.equal(reward.elevatePerms, true)
  assert.equal(reward.silent, true)
  assert.throws(() => read(readPackFtbReward, 'not-registered', rewardPrefix), /unsupported/i)
  assert.throws(() => read(readPackFtbTask, 'item', bytes(fixturePrefix, Buffer.of(4), emptyStack)), /non-canonical/i)
  assert.throws(() => read(readPackFtbTask, 'location', bytes(fixturePrefix, str('minecraft:overworld'), Buffer.of(0))), /end of packet/)
  assert.throws(() => readFtbQuestItemType(new Reader(Buffer.from('feffffff0f', 'hex'))), /invalid/i)
  assert.throws(() => readFtbQuestVarLong(new Reader(Buffer.from('8000', 'hex'))), /non-canonical/i)
})

test('optional native exact fixture fully consumes body without persisting any private quest data',
  { skip: !process.env.OMNI_FTB_QUEST_GRAPH_NATIVE }, () => {
    const wire = readFileSync(process.env.OMNI_FTB_QUEST_GRAPH_NATIVE)
    assert.equal(wire.length, 370985)
    const decoded = graph.decodePackFtbQuestGraph(wire)
    const quests = decoded.groups.flatMap(group => group.chapters.flatMap(chapter => chapter.quests))
    assert.equal(quests.length, 606)
    assert.equal(quests.reduce((n, q) => n + q.tasks.length, 0), 1056)
    assert.equal(quests.reduce((n, q) => n + q.rewards.length, 0), 861)
    function counts (field) {
      const result = {}
      for (const quest of quests) {
        for (const leaf of quest[field]) {
          assert.equal(leaf.type, leaf.data.type)
          const type = leaf.type.slice('ftbquests:'.length)
          result[type] = (result[type] ?? 0) + 1
        }
      }
      return result
    }
    assert.deepEqual(counts('tasks'), { item: 793, advancement: 168, checkmark: 39, kill: 17, stat: 15, structure: 13, biome: 10, location: 1 })
    assert.deepEqual(counts('rewards'), { xp: 606, item: 119, command: 68, gamestage: 34, decursiostage: 34 })
  })
