'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { ProtoDefCompiler } = require('protodef').Compiler
const { str } = require('../codecs')
const { TYPES, SPECIAL_TYPES, readCreateSpecialRecipe, readCreateProcessingRecipe, decodeCreateProcessingRecipe, readForgeIngredient,
  forgeIngredientNativeRead } = require('./create-recipes')

// 47.4.10 with exact Create 6.0.8, via create-recipes-fixture.sh.
// Generated body bytes are sent through the original Java serializer AND
// consumed by its original Java deserializer before this JS independently parses.
const goldens = {
  crushing: 'AQEBAQEAAAEBFgIAPwAAAAB7AA==',
  mixing: 'AQEBmgcBAAIA+gEPbWluZWNyYWZ0OmZsdWlkAgoAAAABZAEBD21pbmVjcmFmdDpmbHVpZAJkAAABD21pbmVjcmFmdDpmbHVpZAR9AC0B',
  deploying: 'Av////8PG2NyZWF0ZTpibG9ja190YWdfaW5ncmVkaWVudA5taW5lY3JhZnQ6bG9nc/////8PCWZvcmdlOm5idAGnBgEKAAADAAZtYXJrZXIAAAABAAABARcDAD+AAAAAAAAB'
}
const sample = type => Buffer.from(goldens[type], 'base64')
const specializedGoldens = {
  "mechanical_crafting": "BQUAAwABAbQLAQABAbQLAQABAbQLAQAAAQG0CwEAAQG0CwEACwEXAQABGAEAARkBAAEaAQABGwEAAR0BAAEgAQABIQEAAR4BAAEfAQABHAEAAQG0CwEAAQG0CwEAAQG0CwEACwEXAQABGAEAARkBAAEaAQABGwEAAR0BAAEgAQABIQEAAR4BAAEfAQABHAEADAEGAQABBAEAAQIBAAG3AgEAAQEBAAEHAQABBQEAAQMBAAEIAQABCgEAAb0CAQABDAEACwEXAQABGAEAARkBAAEaAQABGwEAAR0BAAEgAQABIQEAAR4BAAEfAQABHAEAAQG0CwEAAQG0CwEAAQG0CwEACwEXAQABGAEAARkBAAEaAQABGwEAAR0BAAEgAQABIQEAAR4BAAEfAQABHAEAAQG0CwEAAQG0CwEAAAEBtAsBAAEBtAsBAAEBtAsBAAABggoCAAEBAA==",
  "sequenced_assembly": "AQHBCwEAAxBjcmVhdGU6ZGVwbG95aW5nIW9tbmlmb3JnZV9maXh0dXJlOnNlcXVlbmNlX3N0ZXBfMAICAaYLAQABwQsBAAEB6gkBAAABAaYLAQA/gAAAAAAAABBjcmVhdGU6ZGVwbG95aW5nIW9tbmlmb3JnZV9maXh0dXJlOnNlcXVlbmNlX3N0ZXBfMQIBAaYLAQABAesJAQAAAQGmCwEAP4AAAAAAAAAQY3JlYXRlOmRlcGxveWluZyFvbW5pZm9yZ2VfZml4dHVyZTpzZXF1ZW5jZV9zdGVwXzICAQGmCwEAAQHfCAEAAAEBpgsBAD+AAAAAAAAACQGpCwEAQvAAAAHBCwEAQQAAAAG0CwEAQQAAAAHqCQEAQKAAAAG7BwEAQEAAAAHpCQEAQAAAAAHDCwEAQAAAAAGCBgEAP4AAAAH8BgEAP4AAAAGmCwEAP4AAAAAAAAU="
}
const special = type => Buffer.from(specializedGoldens[type], 'base64')

test('exact Java Create crushing recipe consumes stacks, chance and time', () => {
  const recipe = decodeCreateProcessingRecipe('create:crushing', sample('crushing'))
  assert.deepEqual(recipe, {
    itemInputs: [{ type: 'vanilla', stacks: [{ itemId: 1, count: 1, nbt: null }] }],
    fluidInputs: [], itemOutputs: [{ stack: { itemId: 22, count: 2, nbt: null }, chance: 0.5 }],
    fluidOutputs: [], durationTicks: 123, heat: 'none'
  })
})
test('exact Java Create mixing recipe reads tagged and direct input plus unprefixed fluid output', () => {
  const recipe = decodeCreateProcessingRecipe('create:mixing', sample('mixing'))
  assert.equal(recipe.itemInputs[0].stacks[0].count, 1)
  assert.deepEqual(recipe.fluidInputs, [
    { mode: 'exact_fluid', amountRequired: 250, registry: 'minecraft:fluid', fluidId: 2, nbt: Buffer.from([10, 0, 0, 0]) },
    { mode: 'resolved_tag', amountRequired: 100, matchingStacks: [{ registry: 'minecraft:fluid', fluidId: 2, amount: 100, nbt: null }] }
  ])
  assert.deepEqual(recipe.fluidOutputs, [{ registry: 'minecraft:fluid', fluidId: 4, amount: 125, nbt: null }])
  assert.equal(recipe.durationTicks, 45)
  assert.equal(recipe.heat, 'heated')
})
test('exact Java deploying carries two Forge sentinel ingredients and keep-held-item', () => {
  const recipe = decodeCreateProcessingRecipe('create:deploying', sample('deploying'))
  assert.deepEqual(recipe.itemInputs[0], { type: 'create:block_tag_ingredient', tag: 'minecraft:logs' })
  assert.equal(recipe.itemInputs[1].type, 'forge:nbt')
  assert.equal(recipe.itemInputs[1].stack.nbt.toString('hex'), '0a00000300066d61726b65720000000100')
  assert.equal(recipe.itemOutputs[0].stack.count, 3)
  assert.equal(recipe.keepHeldItem, true)
})
test('standalone readers leave the next serializer/body untouched', () => {
  const assembled = Buffer.concat([Buffer.from([0xa5]), sample('crushing'), sample('mixing')])
  const first = readCreateProcessingRecipe('create:crushing', assembled, 1)
  assert.equal(first.size, sample('crushing').length)
  const next = readCreateProcessingRecipe('create:mixing', assembled, first.size + 1)
  assert.equal(next.size, sample('mixing').length)
  assert.equal(next.value.durationTicks, 45)
  assert.equal(readForgeIngredient(sample('deploying'), 1).value.type, 'create:block_tag_ingredient')
})
test('unknown serializer, unknown sentinel discriminator, trailing and truncation all fail', () => {
  const sentinel = Buffer.from('ffffffff0f', 'hex')
  const unknown = Buffer.concat([sentinel, str('unverified:ingredient')])
  assert.throws(() => readForgeIngredient(unknown), /Unsupported Forge ingredient/)
  assert.throws(() => decodeCreateProcessingRecipe('create:sequenced_assembly', sample('crushing')), /Unsupported/)
  assert.throws(() => decodeCreateProcessingRecipe('create:crushing', sample('crushing').subarray(0, -1)), /end/)
  assert.throws(() => decodeCreateProcessingRecipe('create:crushing', Buffer.concat([sample('crushing'), Buffer.from([0])])), /trailing/)
  assert.equal(TYPES.length, 15)
})
test('guard rails reject bad list size, nested unbound recursion and invalid heat', () => {
  const sentinel = Buffer.from('ffffffff0f', 'hex')
  const branch = Buffer.concat([sentinel, str('forge:compound'), Buffer.from([1])])
  const nested = Buffer.concat([...Array(26).fill(branch), Buffer.from([0])])
  assert.throws(() => readForgeIngredient(nested), /nesting limit/)
  assert.throws(() => readForgeIngredient(Buffer.from([0x81, 0x08])), /size/)
  const badHeat = sample('crushing'); badHeat[badHeat.length - 1] = 3
  assert.throws(() => decodeCreateProcessingRecipe('create:crushing', badHeat), /VarInt/)
})
test('native scoped ProtoDef reader keeps standard ingredient array or exact custom record', () => {
  const compiler = new ProtoDefCompiler()
  compiler.readCompiler.addNativeType('ingredient', forgeIngredientNativeRead)
  const proto = compiler.compileProtoDefSync()
  const original = proto.parsePacketBuffer('ingredient', sample('crushing'), 1)
  assert.deepEqual(original.data, [{ present: true, itemId: 1, itemCount: 1, nbtData: undefined }])
  const custom = proto.parsePacketBuffer('ingredient', sample('deploying'), 1)
  assert.deepEqual(custom.data, { type: 'create:block_tag_ingredient', tag: 'minecraft:logs' })
  assert.equal(custom.metadata.size, readForgeIngredient(sample('deploying'), 1).size)
})

test('Java mechanical crafting consumes vanilla-shaped data and both mirroring flags', () => {
  const body = special('mechanical_crafting')
  const r = readCreateSpecialRecipe('create:mechanical_crafting', body)
  assert.equal(r.size, body.length)
  assert.equal(r.value.width, 5)
  assert.equal(r.value.height, 5)
  assert.equal(r.value.ingredients.length, 25)
  assert.equal(r.value.result.count, 2)
  assert.equal(r.value.isMechanical, true)
  assert.equal(r.value.acceptsMirrored, false)
  assert.equal(r.value.showNotification, true)
  const onlyShaped = Buffer.concat([body.subarray(0, -2), Buffer.from([0, 0xaa])])
  const fallback = readCreateSpecialRecipe('create:mechanical_crafting', onlyShaped)
  assert.equal(fallback.size, onlyShaped.length - 1)
  assert.equal(fallback.value.isMechanical, false)
  assert.throws(() => readCreateSpecialRecipe('create:mechanical_crafting', body.subarray(0, -1)), /end/)
})
test('Java sequenced assembly consumes auditable nested bodies, weighted results, and 32-bit loops', () => {
  const body = special('sequenced_assembly')
  const r = readCreateSpecialRecipe('create:sequenced_assembly', body)
  assert.equal(r.size, body.length)
  assert.deepEqual(r.value.sequence.map(x => x.id), [0, 1, 2].map(i => 'omniforge_fixture:sequence_step_' + i))
  assert.deepEqual(r.value.sequence.map(x => x.serializer), Array(3).fill('create:deploying'))
  assert.deepEqual(r.value.sequence.map(x => x.recipe.keepHeldItem), [false, false, false])
  assert.equal(r.value.loops, 5)
  assert.deepEqual(r.value.resultPool.map(x => x.chance), [120, 8, 8, 5, 3, 2, 2, 1, 1])
  assert.equal(r.value.transitionalItem.stack.count, 1)
  assert.deepEqual(SPECIAL_TYPES.slice(0, 2), ['create:mechanical_crafting', 'create:sequenced_assembly'])
  const unknownNested = Buffer.from(body)
  unknownNested.write('unknown:unknownx', body.indexOf('create:deploying'), 'utf8') // same-length as create:deploying
  assert.throws(() => readCreateSpecialRecipe('create:sequenced_assembly', unknownNested), /Unsupported Create processing/)
})

test('exact Java SimpleCrafting serializers consume only their category ordinal', () => {
  for (const type of ['create:item_copying', 'create:toolbox_dyeing']) {
    const framing = Buffer.from([0x42, 3, 0x43]) // exact Create writer body is 03 (category: misc)
    assert.deepEqual(readCreateSpecialRecipe(type, framing, 1), { value: { category: 3 }, size: 1 })
    assert.throws(() => readCreateSpecialRecipe(type, Buffer.from([4])), /VarInt/)
  }
  assert.equal(TYPES.length + SPECIAL_TYPES.length, 19)
})

test('real Moonlight block swap retains wood IDs and nested audited Forge ingredient', () => {
  const golden = Buffer.from('/////w8ZbW9vbmxpZ2h0OmJsb2NrX3R5cGVfc3dhcAl3b29kX3R5cGUNbWluZWNyYWZ0Om9haw1xdWFyazphbmNpZW50AQHOBgEA', 'base64')
  const { value, size } = readForgeIngredient(golden)
  assert.equal(size, golden.length)
  assert.deepEqual(value, { type: 'moonlight:block_type_swap', blockType: 'wood_type', from: 'minecraft:oak', to: 'quark:ancient',
    inner: { type: 'vanilla', stacks: [{ itemId: 846, count: 1, nbt: null }] } })
  const unknown = Buffer.from(golden)
  unknown.write('xxxx_xxxx', golden.indexOf('wood_type'), 'utf8')
  assert.throws(() => readForgeIngredient(unknown), /Moonlight block type/)
  assert.throws(() => readForgeIngredient(golden.subarray(0, -1)), /end/)
})

test('exact Tetra scroll ingredient normalizes ScrollData and preserves its bounded NBT', () => {
  const golden = Buffer.from('/////w8MdGV0cmE6c2Nyb2xsAbsKAQoAAAoADkJsb2NrRW50aXR5VGFnCQAEZGF0YQoAAAABAQAJaW50cmljYXRlAQMACG1hdGVyaWFsAAAAAgkACnNjaGVtYXRpY3MIAAAAAQAKbWluZWNyYWZ0OggABnJpYmJvbgAGZThiMzJjCAADa2V5AAtob25lL2dpbGRfNAAAAA==', 'base64')
  const { value, size } = readForgeIngredient(golden)
  assert.equal(size, golden.length)
  assert.equal(value.type, 'tetra:scroll')
  assert.equal(value.stack.itemId, 1339)
  assert.equal(value.stack.count, 1)
  assert.equal(value.stack.nbt[0], 10)
  assert.deepEqual(value.scroll, { key: 'hone/gild_4', details: undefined, intricate: true, material: 2,
    ribbon: 15250220, glyphs: [], schematics: ['minecraft:'], effects: [] })
  const empty = Buffer.concat([Buffer.from('ffffffff0f', 'hex'), str('tetra:scroll'), Buffer.from([0])])
  assert.throws(() => readForgeIngredient(empty), /requires a present stack/)
  assert.throws(() => readForgeIngredient(golden.subarray(0, -1)), /end/)
})
