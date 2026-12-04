'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const { decodeWaystonesClientbound, createWaystonesAdapter } = require('./waystones')
const { RECIPE, waystonesRecipeTypes, validateWaystonesRecipe } = require('./waystones-recipe')

const produce = input => Buffer.from(input, 'hex')
// These bytes came from IndexedMessageCodec.build on the pinned Waystones and
// Balm JARs loaded in real local Forge 47.4.10. All fixture values are synthetic.
const samples = Object.fromEntries(Object.entries({
  update: '0612345678123456789abc0123456789ab1277617973746f6e65733a77617973746f6e650a4f6d6e6920636166c3a901136d696e6563726166743a6f766572776f726c64ffffa9c0030a7fc403',
  known: '071277617973746f6e65733a77617973746f6e65000112345678123456789abc0123456789ab1277617973746f6e65733a77617973746f6e650a4f6d6e6920636166c3a901136d696e6563726166743a6f766572776f726c64ffffa9c0030a7fc403',
  effect: '08ffffa9c0030a7fc4',
  cooldowns: '0900007048860ddf790000000000000315',
  config: '0a'
}).map(([key, hex]) => [key, produce(hex)]))

const stone = {
  uid: '12345678-1234-5678-9abc-0123456789ab', stoneType: 'waystones:waystone',
  name: 'Omni café', global: true, dimension: 'minecraft:overworld',
  pos: { x: -345, y: -60, z: 12455 }, origin: 'village'
}

test('freshly generated Java encoder bytes exactly match fixtures', { skip: !process.env.OMNI_WAYSTONES_JAVA_LINES }, () => {
  const lines = readFileSync(process.env.OMNI_WAYSTONES_JAVA_LINES, 'utf8').split(/\r?\n/)
  const generated = Object.fromEntries(lines
    .map(line => /^OMNI_WAYSTONES_SAMPLE (\S+) ([a-f0-9]+)$/.exec(line))
    .filter(Boolean).map(([, key, hex]) => [key, produce(hex)]))
  assert.deepEqual(generated, samples)
})

test('Waystones exact Forge wire fixture decodes all five registered clientbound messages', () => {
  assert.deepEqual(decodeWaystonesClientbound(samples.update), { kind: 'update', stone })
  assert.deepEqual(decodeWaystonesClientbound(samples.known), { kind: 'known', type: 'waystones:waystone', stones: [stone] })
  assert.deepEqual(decodeWaystonesClientbound(samples.effect), { kind: 'teleport_effect', pos: stone.pos })
  assert.deepEqual(decodeWaystonesClientbound(samples.cooldowns), {
    kind: 'cooldowns', inventoryButtonUntil: 123456789012345n, warpStoneUntil: 789n
  })
  assert.deepEqual(decodeWaystonesClientbound(samples.config), { kind: 'config', sync: {} })
})

test('observer records data per session but never writes packets or requests teleport', () => {
  const recv = createWaystonesAdapter()
  const emitted = []
  const client = { write () { assert.fail('client writes are forbidden') } }
  for (const sample of Object.values(samples)) assert.equal(recv.handler.play(sample, client, (event, fields) => emitted.push([event, fields])), undefined)
  assert.equal(emitted.length, 5)
  assert.equal(emitted[2][0], 'waystones_teleport_effect_observed')
  assert.deepEqual(recv.state().stones, [stone])
  assert.deepEqual([...recv.state().memberships], [['waystones:waystone', [stone.uid]]])
  assert.deepEqual(recv.state().lastTeleportEffect, stone.pos)
  assert.equal(recv.state().cooldowns.warpStoneUntil, 789n)
  assert.deepEqual(recv.state().config, {})
  assert.deepEqual(createWaystonesAdapter().state().stones, [])
})

test('list replacement removes membership but does not erase the observed manager record', () => {
  const recv = createWaystonesAdapter()
  recv.handler.play(samples.known)
  const emptyList = produce('071277617973746f6e65733a77617973746f6e650000')
  recv.handler.play(emptyList)
  assert.deepEqual(recv.state().stones, [stone])
  assert.deepEqual([...recv.state().memberships], [['waystones:waystone', []]])
})

test('Waystones rejects unknown and serverbound message IDs or wrong trailing data', () => {
  for (let i = 0; i < 6; ++i) assert.throws(() => decodeWaystonesClientbound(Buffer.from([i])), /Serverbound-only/)
  assert.throws(() => decodeWaystonesClientbound(Buffer.from([0x0b])), /Unknown/)
  assert.throws(() => decodeWaystonesClientbound(Buffer.from([0x0a, 0])), /trailing/)
  assert.throws(() => decodeWaystonesClientbound(samples.cooldowns.subarray(0, -1)), /end of packet/)
})

test('Waystones rejects invalid counts, identity format, bad origin or duplicate list UUID', () => {
  const wrongCount = Buffer.from(samples.known.subarray(0, 22))
  wrongCount.writeInt16BE(-1, 20)
  assert.throws(() => decodeWaystonesClientbound(wrongCount), /list count/)
  const oversizedCount = Buffer.from(wrongCount)
  oversizedCount.writeInt16BE(4097, 20)
  assert.throws(() => decodeWaystonesClientbound(oversizedCount), /list count/)
  const duplicate = Buffer.concat([samples.known, samples.update.subarray(1)])
  duplicate.writeInt16BE(2, 20)
  assert.throws(() => decodeWaystonesClientbound(duplicate), /Duplicate UUID/)
  const wrongOrigin = Buffer.from(samples.update)
  wrongOrigin[wrongOrigin.length - 1] = 5
  assert.throws(() => decodeWaystonesClientbound(wrongOrigin), /VarInt/)
  const malformedName = Buffer.from(samples.update)
  malformedName[37] = 0xff
  assert.throws(() => decodeWaystonesClientbound(malformedName), /utf-8|end of packet/i)
})

const recipeGolden = '021477617973746f6e65733a776172705f706c6174651777617973746f6e65733a617474756e65645f736861726401850a01000101c8060100040101840a01000101840a01000101840a01000101840a01001477617973746f6e65733a776172705f706c6174652177617973746f6e65733a6372756d626c696e675f617474756e65645f736861726401860a04000101b807010004010180060100010180060100010180060100010180060100'

test('shipping WarpPlate recipes decode from original Java packet bytes with exact boundaries', () => {
  const mc = require('minecraft-protocol')
  const { integer } = require('../codecs')
  const source = require('minecraft-data')('1.20.1').protocol.play.toClient.types
  const id = Object.entries(source.packet[1][0].type[1].mappings).find(([, name]) => name === 'declare_recipes')[0]
  const schema = structuredClone(source.packet_declare_recipes)
  const recipe = schema[1].find(field => field.name === 'recipes').type[1].type
  const switches = recipe[1].find(field => field.name === 'data').type[1].fields
  Object.assign(switches, Object.fromEntries(waystonesRecipeTypes()))
  const config = { version: '1.20.1', state: 'play',
    customPackets: { '1.20': { play: { toClient: { types: { packet_declare_recipes: schema } } } } } }
  const payload = Buffer.concat([integer(Number(id)), produce(recipeGolden)])
  const result = mc.createDeserializer({ ...config, isServer: false }).parsePacketBuffer(payload)
  assert.equal(result.metadata.size, payload.length)
  const entries = result.data.params.recipes
  assert.deepEqual(entries.map(e => e.recipeId), ['waystones:attuned_shard', 'waystones:crumbling_attuned_shard'])
  assert.deepEqual(entries.map(e => validateWaystonesRecipe(e.data).result.itemCount), [1, 4])
  assert.deepEqual(entries.map(e => e.data.secondary.map(i => i.length)), [[1, 1, 1, 1], [1, 1, 1, 1]])
  assert.ok(entries.every(e => e.type === RECIPE))
  assert.throws(() => validateWaystonesRecipe({ ...entries[0].data, secondary: [] }), /Invalid/)
  const fields = waystonesRecipeTypes().get(RECIPE)[1]
  fields[0].type = 'i32'
  assert.equal(waystonesRecipeTypes().get(RECIPE)[1][0].type, 'slot')
})

test('fresh Java WarpPlate recipe capture matches the stored exact bytes', { skip: !process.env.OMNI_WAYSTONES_JAVA_LINES }, () => {
  const lines = readFileSync(process.env.OMNI_WAYSTONES_JAVA_LINES, 'utf8').split(/\r?\n/)
  const matching = lines.filter(line => line.startsWith('OMNI_WAYSTONES_RECIPE_SAMPLE '))
  assert.deepEqual(matching, ['OMNI_WAYSTONES_RECIPE_SAMPLE ' + recipeGolden])
})

const balmGolden = '001077617973746f6e65733a636f6d6d6f6e00040f696e76656e746f7279427574746f6e010f696e76656e746f7279427574746f6e0009636f6f6c646f776e730620676c6f62616c57617973746f6e65436f6f6c646f776e4d756c7469706c6965723ff0000000000000117761727053746f6e65436f6f6c646f776e0000001e107761727053746f6e6555736554696d65000000201077617270506c61746555736554696d65000000140d7363726f6c6c55736554696d650000002017696e76656e746f7279427574746f6e436f6f6c646f776e0000012c0c7265737472696374696f6e7307127265737472696374546f43726561746976650015726573747269637452656e616d65546f4f776e6572001d67656e65726174656457617973746f6e6573556e627265616b61626c6500107472616e73706f72744c656173686564011b7472616e73706f72744c65617368656444696d656e73696f6e616c010f64696d656e73696f6e616c576172700000000027676c6f62616c57617973746f6e655365747570526571756972657343726561746976654d6f646501067870436f73740d0d696e76657273655870436f73740010626c6f636b7350657258704c6576656c000003e8116d696e696d756d426173655870436f73740000000000000000116d6178696d756d426173655870436f73744008000000000000107870436f73745065724c656173686564000000001564696d656e73696f6e616c576172705870436f7374000000031e676c6f62616c57617973746f6e655870436f73744d756c7469706c6965720000000000000000197761727053746f6e655870436f73744d756c7469706c69657200000000000000001877617973746f6e655870436f73744d756c7469706c69657200000000000000001a736861726573746f6e655870436f73744d756c7469706c696572000000000000000019706f727473746f6e655870436f73744d756c7469706c69657200000000000000001977617270506c6174655870436f73744d756c7469706c69657200000000000000001f696e76656e746f7279427574746f6e5870436f73744d756c7469706c6965720000000000000000'
test('Balm typed Waystones config is distinct from the empty legacy sync', () => {
  const { decodeWaystonesBalmConfig, createWaystonesBalmAdapter } = require('./waystones-balm')
  const raw = produce(balmGolden)
  const config = decodeWaystonesBalmConfig(raw)
  assert.equal(config.inventoryButton.inventoryButton, '')
  assert.equal(config.cooldowns.warpStoneUseTime, 32)
  assert.equal(config.restrictions.dimensionalWarp, 'ALLOW')
  assert.equal(config.xpCost.maximumBaseXpCost, 3)
  assert.throws(() => decodeWaystonesBalmConfig(raw.subarray(0, -1)), /end of packet/)
  const badSchema = Buffer.from(raw)
  badSchema[2] = 0x78
  assert.throws(() => decodeWaystonesBalmConfig(badSchema), /Unaudited/)
  const balm = createWaystonesBalmAdapter()
  assert.equal(balm.handler.play(raw, { write () { assert.fail('client writes are forbidden') } }), undefined)
  assert.equal(balm.state().xpCost.blocksPerXpLevel, 1000)
})

test('fresh Balm Forge config encoder matches the verified typed fixture', { skip: !process.env.OMNI_WAYSTONES_JAVA_LINES }, () => {
  const lines = readFileSync(process.env.OMNI_WAYSTONES_JAVA_LINES, 'utf8').split(/\r?\n/)
  assert.ok(lines.includes('OMNI_WAYSTONES_BALM_SAMPLE balm-config ' + balmGolden))
})
