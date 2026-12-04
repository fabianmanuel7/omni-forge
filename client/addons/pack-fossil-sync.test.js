'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { str } = require('../codecs')
const { CHANNELS, decodeFossilSync, createFossilSyncAdapter } = require('./pack-fossil-sync')
const gold = Object.freeze({
  entityInfo: Buffer.from('010464656d6f3ff00000000000004000000000000000400800000000000040100000000000003fe80000000000003fc00000000000003fd00000000000003fd80000000000003fe00000000000003fe40000000000003fec000000000000402000000000000040220000000000003fc00000000000003fd0000000000000094e4f435455524e414c0a5441494c5f5357494e470941525448524f504f440b5445525249544f5249414c0b415155415449435f47454d0e57414c4b5f414e445f474c494445084f4d4e49564f52453e8000003f0000003f400000000000080000000c00000040000000070100', 'hex'),
  foodMappings: Buffer.from('0105504c414e5401000000000000000701044649534801000002f90000001001044d454154010d6d696e6563726166743a636f7700000014010d6d696e6563726166743a636f77', 'hex'),
  entityVariants: Buffer.from('010464656d6f01056e6967687404076e616d65746167046d6f7373036e62740744656d6f4b657906636f6e6669670970726f62654f6e6c7904646174653fd000000000000000000002000000070000000e056e696768740d70726f62655f74657874757265010001', 'hex'),
  config: Buffer.from('010a6578616d706c65496e74ffffffef010b6578616d706c65466c616701', 'hex')
})

test('all four Fossil startup packet bodies roundtrip to typed state from original Java writers', () => {
  const data = decodeFossilSync(CHANNELS.entityInfo, gold.entityInfo).entities.demo
  assert.equal(data.attributes.maxDamage, 2)
  assert.equal(data.attributes.sprintMod, 0.75)
  assert.equal(data.attributes.maxKnockBackResistance, 0.25)
  assert.equal(data.ai.moving, 'WALK_AND_GLIDE')
  assert.equal(data.diet, 'OMNIVORE')
  assert.equal(data.eggScale, 0.25)
  assert.equal(data.maxHunger, 64)
  assert.equal(data.canBeRidden, true)
  const food = decodeFossilSync(CHANNELS.foodMappings, gold.foodMappings)
  assert.equal(food.blocks.PLANT[0], 7)
  assert.equal(food.items.FISH[761], 16)
  assert.equal(food.entityTypes.MEAT['minecraft:cow'], 20)
  assert.deepEqual(food.entities, ['minecraft:cow'])
  const variant = decodeFossilSync(CHANNELS.entityVariants, gold.entityVariants).entities.demo.night
  assert.equal(variant.variantId, 'night')
  assert.equal(variant.textureName, 'probe_texture')
  assert.equal(variant.hasGenderTextures, true)
  assert.deepEqual(variant.conditions, [
    { type: 'nametag', nameTagName: 'moss' }, { type: 'nbt', nbtKey: 'DemoKey' },
    { type: 'config', configKey: 'probeOnly' }, { type: 'date', chance: 0.25, mode: 2, month: 7, day: 14 }
  ])
  const config = decodeFossilSync(CHANNELS.config, gold.config)
  assert.equal(config.integers.exampleInt, -17)
  assert.equal(config.booleans.exampleFlag, true)
})

test('observer owns separate replaceable typed snapshots and emits only counts', () => {
  const { state, handlers, observe, reset } = createFossilSyncAdapter()
  const events = []
  const report = (...args) => events.push(args)
  for (const [name, id] of Object.entries(CHANNELS)) handlers[id](gold[name], report)
  assert.deepEqual(events.map(e => e[0]), [
    'fossil_sync_entity_info', 'fossil_sync_food_mappings', 'fossil_sync_entity_variants', 'fossil_sync_config'
  ])
  assert.deepEqual(events[1][1], { blockEntries: 1, itemEntries: 1, entityTypeEntries: 1, entities: 1, observed: 2 })
  assert.equal(Object.isFrozen(state().snapshots.entity_info.entities.demo.ai), true)
  observe(CHANNELS.config, Buffer.from([0, 0]), report)
  assert.equal(state().observed, 5)
  assert.equal(Object.keys(state().snapshots.config.integers).length, 0)
  assert.equal(state().snapshots.food_mappings.entities[0], 'minecraft:cow')
  reset()
  assert.deepEqual(state(), { observed: 0, snapshots: {} })
})

test('fails closed on wrong subtype, malformed nested values, duplicate and trailing fields', () => {
  for (const [name, id] of Object.entries(CHANNELS)) {
    assert.throws(() => decodeFossilSync(id, gold[name].subarray(0, -1)), /Unexpected end/)
    assert.throws(() => decodeFossilSync(id, Buffer.concat([gold[name], Buffer.from([0])])), /trailing/)
  }
  assert.throws(() => decodeFossilSync('fossil:sync_channel/unknown', Buffer.alloc(0)), /Unsupported/)
  const duplicate = Buffer.from('0201780000000101780000000200', 'hex')
  assert.throws(() => decodeFossilSync(CHANNELS.config, duplicate), /Duplicate/)
  const unknownVariant = Buffer.concat([Buffer.from([1]), str('dino'), Buffer.from([1]), str('demo'),
    Buffer.from([1]), str('not_registered')])
  assert.throws(() => decodeFossilSync(CHANNELS.entityVariants, unknownVariant), /Unknown Fossil variant condition/)
  const unknownFood = Buffer.concat([Buffer.from([1]), str('UNKNOWN')])
  assert.throws(() => decodeFossilSync(CHANNELS.foodMappings, unknownFood), /Unknown Fossil sync enum/)
})
