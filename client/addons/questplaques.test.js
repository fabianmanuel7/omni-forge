'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { decodeQuestCompletion, createQuestPlaquesAdapter } = require('./questplaques')

function bytes (ordinal, questId) {
  const out = Buffer.alloc(10)
  out[1] = ordinal
  out.writeBigInt64BE(questId, 2)
  return out
}
test('QuestPlaques has an exact read-only message for either mod source, preserving signed IDs', () => {
  assert.deepEqual(decodeQuestCompletion(bytes(0, 918993727641223111n)),
    { source: 'ftb_quests', questId: '918993727641223111' })
  assert.deepEqual(decodeQuestCompletion(bytes(1, -9223372036854775808n)),
    { source: 'custom_quests', questId: '-9223372036854775808' })
})
test('QuestPlaques explicitly refuses unknown, truncated or extended messages', () => {
  assert.throws(() => decodeQuestCompletion(Buffer.from([1])), /Unknown/)
  assert.throws(() => decodeQuestCompletion(bytes(2, 1n)), /VarInt/)
  assert.throws(() => decodeQuestCompletion(bytes(0, 1n).subarray(0, 7)), /Unexpected end/)
  assert.throws(() => decodeQuestCompletion(Buffer.concat([bytes(0, 1n), Buffer.from([0])])), /trailing/)
})
test('QuestPlaques notifies the console and never emits an outbound response', () => {
  const adapter = createQuestPlaquesAdapter()
  let state
  assert.equal(adapter.handler.play(bytes(0, -2n), null, (_, value) => { state = value }), undefined)
  assert.deepEqual(adapter.state(), { lastCompletion: { source: 'ftb_quests', questId: '-2' }, observed: 1 })
  assert.equal(state.questId, '-2')
})
