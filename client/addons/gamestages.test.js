'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const mc = require('minecraft-protocol')
const { integer, str } = require('../codecs')
const { decodeGameStagesSnapshot, createGameStagesAdapter } = require('./gamestages')
const { installGameStagesCommands, installBookshelfRecipes } = require('./gamestages-registries')

const i32 = n => {
  const buffer = Buffer.alloc(4)
  buffer.writeInt32BE(n)
  return buffer
}
const stagePacket = (...names) => Buffer.concat([integer(0), i32(names.length), ...names.map(str)])
const snapshot = entries => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [] })
const wire = client => {
  const common = { version: client.version, state: 'play', customPackets: client.customPackets }
  return {
    encode: mc.createSerializer({ ...common, isServer: true }),
    decode: mc.createDeserializer({ ...common, isServer: false })
  }
}

test('GameStages snapshots have signed big-endian counts and atomically replace state', () => {
  const adapter = createGameStagesAdapter()
  const reports = []
  const report = (event, payload) => reports.push({ event, ...payload })
  const unusedClient = { write () { assert.fail('No serverbound stage messages') } }
  adapter.handler.play(stagePacket('Basic', 'BASIC', 'next'), unusedClient, report)
  assert.deepEqual(adapter.state().stages, ['basic', 'next'])
  assert.throws(() => adapter.handler.play(Buffer.from([0, 0, 0, 0, 1]), unusedClient), /end of packet/)
  assert.deepEqual(adapter.state().stages, ['basic', 'next'])
  adapter.handler.play(stagePacket(), unusedClient, report)
  assert.deepEqual(adapter.state().stages, [])
  assert.deepEqual(reports.map(row => row.stages), [['basic', 'next'], []])
  assert.equal(createGameStagesAdapter().state().snapshots, 0)
})

test('GameStages rejects wrong discriminator, malformed lists and incorrect Java limits', () => {
  assert.throws(() => decodeGameStagesSnapshot(Buffer.from([1])), /Unknown/)
  assert.throws(() => decodeGameStagesSnapshot(Buffer.concat([Buffer.from([0]), i32(-1)])), /stage count/)
  assert.throws(() => decodeGameStagesSnapshot(Buffer.concat([Buffer.from([0]), i32(4097)])), /stage count/)
  assert.throws(() => decodeGameStagesSnapshot(stagePacket('x'.repeat(32768))), /UTF-16/)
  assert.throws(() => decodeGameStagesSnapshot(Buffer.concat([stagePacket(), Buffer.from([0])])), /trailing/)
})

test('Bookshelf stage argument consumes its real UTF list, leaving later fields intact', () => {
  const client = { version: '1.20.1' }
  const ids = [['brigadier:bool', 0], ['bookshelf:stages', 80], ['bookshelf:font', 81], ['bookshelf:item_output', 82]]
  installGameStagesCommands(snapshot(ids), client)
  const { encode, decode } = wire(client)
  const flags = { unused: 0, has_custom_suggestions: 0, has_redirect_node: 0, has_command: 1, command_node_type: 2 }
  const packet = encode.createPacketBuffer({ name: 'declare_commands', params: { rootIndex: 2, nodes: [
    { flags, children: [], extraNodeData: { name: 'stage', parser: 'bookshelf:stages', properties: ['one', 'two'] } },
    { flags, children: [], extraNodeData: { name: 'font', parser: 'bookshelf:font' } },
    { flags: { ...flags, has_command: 0, command_node_type: 0 }, children: [0, 1] }
  ] } })
  const result = decode.parsePacketBuffer(packet)
  assert.equal(result.metadata.size, packet.length)
  assert.deepEqual(result.data.params.nodes[0].extraNodeData.properties, ['one', 'two'])
  assert.equal(result.data.params.nodes[1].extraNodeData.parser, 'bookshelf:font')
  assert.equal(result.data.params.rootIndex, 2)
  assert.throws(() => installGameStagesCommands(snapshot([...ids, ['bookshelf:unverified', 83]]), { version: '1.20.1' }), /Unsupported/)
})

test('exact Bookshelf durability recipe wire variants coexist with vanilla resource registry', () => {
  const client = { version: '1.20.1' }
  const entries = [['minecraft:crafting_shapeless', 0], ['bookshelf:shaped_durability', 24],
    ['bookshelf:shapeless_durability', 25]]
  const map = installBookshelfRecipes(snapshot(entries), client)
  assert.equal(map.ids.get(24), 'bookshelf:shaped_durability')
  const { encode, decode } = wire(client)
  const shaped = { width: 1, height: 2, group: 'group', ingredients: [[[], []]],
    result: { present: false }, damage: 129, category: 1 }
  const shapeless = { group: '', ingredients: [[]], category: 2, result: { present: false }, damage: 129 }
  const raw = encode.createPacketBuffer({ name: 'declare_recipes', params: { recipes: [
    { type: 'bookshelf:shaped_durability', recipeId: 'fixture:shaped', data: shaped },
    { type: 'bookshelf:shapeless_durability', recipeId: 'fixture:shapeless', data: shapeless }
  ] } })
  const result = decode.parsePacketBuffer(raw)
  assert.equal(result.metadata.size, raw.length)
  assert.deepEqual(result.data.params.recipes.map(recipe => recipe.data), [shaped, shapeless])
  assert.throws(() => installBookshelfRecipes(snapshot([...entries, ['bookshelf:unverified', 26]]), { version: '1.20.1' }), /Unsupported/)
})

test('exported Bookshelf parser definitions are fresh and detached at all nesting levels', () => {
  const { bookshelfCommandArgumentTypes } = require('./gamestages-registries')
  const first = bookshelfCommandArgumentTypes()
  first.get('bookshelf:stages')[1].countType = 'i8'
  first.delete('bookshelf:font')
  const fresh = bookshelfCommandArgumentTypes()
  assert.equal(fresh.get('bookshelf:stages')[1].countType, 'i32')
  assert.equal(fresh.get('bookshelf:font'), 'void')
})
