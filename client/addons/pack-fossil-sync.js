'use strict'

const { Reader } = require('../codecs')

const PREFIX = 'fossil:sync_channel/'
const CHANNELS = Object.freeze({
  entityInfo: PREFIX + '5ecf814711a7357f8ebd58d771f05139',
  foodMappings: PREFIX + '2ae61e410df635b2b2c2d4eaa7b7afcb',
  entityVariants: PREFIX + '600dc9ad56393757ae8315ba075af416',
  config: PREFIX + 'f58da9d045d839f69fc6dd355effa92e'
})
const ATTRIBUTE_FIELDS = Object.freeze(['baseDamage', 'maxDamage', 'baseHealth', 'maxHealth', 'sprintMod', 'baseSpeed',
  'minSpeed', 'maxSpeed', 'baseSwimSpeed', 'minSwimSpeed', 'maxSwimSpeed', 'baseArmor', 'maxArmor',
  'baseKnockBackResistance', 'maxKnockBackResistance'])
const AI_FIELDS = Object.freeze({
  activity: 'DIURNAL NOCTURNAL BOTH NO_SLEEP',
  attacking: 'BASIC KNOCK_UP GRAB TAIL_SWING CHARGE DROWN DROP STOMP JUMP NONE',
  climbing: 'NONE ARTHROPOD',
  response: 'CALM SCARED TERRITORIAL AGGRESSIVE WATER_AGGRESSIVE WATER_CALM',
  taming: 'IMPRINTING FEEDING GEM AQUATIC_GEM NONE',
  moving: 'WALK FLIGHT AQUATIC SEMI_AQUATIC WALK_AND_GLIDE'
})
const DIETS = 'CARNIVORE HERBIVORE OMNIVORE PISCIVORE CARNIVORE_EGG INSECTIVORE PISCI_CARNIVORE PASSIVE'
const FOOD_TYPES = 'MEAT PLANT FISH EGG'
const MAX_MAP_ENTRIES = 16384
const MAX_TOTAL_ENTRIES = 32768
const i32 = r => r.take(4).readInt32BE(0)

function finite (n) {
  if (!Number.isFinite(n)) throw new Error('Invalid Fossil sync non-finite number')
  return n
}
const double = r => finite(r.take(8).readDoubleBE(0))
const float = r => finite(r.take(4).readFloatBE(0))

function enumValue (r, members) {
  const value = r.string(64)
  if (!members.split(' ').includes(value)) throw new Error('Unknown Fossil sync enum ' + value)
  return value
}

function decodeFossilSync (channel, payload) {
  if (!Object.values(CHANNELS).includes(channel)) throw new Error('Unsupported Fossil sync subtype ' + channel)
  const r = new Reader(payload)
  let total = 0
  const count = limit => {
    const n = r.count(limit)
    total += n
    if (total > MAX_TOTAL_ENTRIES) throw new Error('Fossil sync total entries exceed limit')
    return n
  }
  function map (readKey, readValue, limit = MAX_MAP_ENTRIES) {
    const n = count(limit)
    const result = Object.create(null)
    for (let j = 0; j < n; j++) {
      const key = readKey(r)
      if (Object.hasOwn(result, key)) throw new Error('Duplicate Fossil sync map key ' + key)
      result[key] = readValue(r)
    }
    return Object.freeze(result)
  }
  const text = rr => rr.string(1024)
  const registryId = rr => {
    const id = i32(rr)
    if (id < 0) throw new Error('Invalid Fossil food wire registry ID')
    return id
  }
  const resource = rr => rr.resource()
  const food = rr => enumValue(rr, FOOD_TYPES)

  function entityInfo (rr) {
    const attributes = Object.freeze(Object.fromEntries(ATTRIBUTE_FIELDS.map(name => [name, double(rr)])))
    const ai = Object.freeze(Object.fromEntries(Object.entries(AI_FIELDS).map(([name, values]) => [name, enumValue(rr, values)])))
    const diet = enumValue(rr, DIETS)
    const eggScale = float(rr)
    const minScale = float(rr)
    const maxScale = float(rr)
    const teenAgeDays = i32(rr)
    const adultAgeDays = i32(rr)
    const maxHunger = i32(rr)
    const maxPopulation = i32(rr)
    const canBeRidden = rr.bool()
    const breaksBlocks = rr.bool()
    return Object.freeze({ attributes, ai, diet, eggScale, minScale, maxScale, teenAgeDays, adultAgeDays,
      maxHunger, maxPopulation, canBeRidden, breaksBlocks })
  }

  function condition (rr) {
    const type = rr.string(32)
    switch (type) {
      case 'nametag': return Object.freeze({ type, nameTagName: text(rr) })
      case 'nbt': return Object.freeze({ type, nbtKey: text(rr) })
      case 'config': return Object.freeze({ type, configKey: text(rr) })
      case 'date': {
        const chance = double(rr)
        const mode = i32(rr)
        const month = i32(rr)
        const day = i32(rr)
        const monthDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
        if (mode < 0 || mode > 2 || month < 1 || month > 12 || day < 1 || day > monthDays[month - 1]) {
          throw new Error('Invalid Fossil variant date')
        }
        return Object.freeze({ type, chance, mode, month, day })
      }
      default: throw new Error('Unknown Fossil variant condition ' + type)
    }
  }

  function variant (rr) {
    const conditions = Object.freeze(Array.from({ length: count(128) }, () => condition(rr)))
    const variantId = text(rr)
    const textureName = text(rr)
    const hasBabyTexture = rr.bool()
    const hasTeenTexture = rr.bool()
    const hasGenderTextures = rr.bool()
    return Object.freeze({ conditions, variantId, textureName, hasBabyTexture, hasTeenTexture, hasGenderTextures })
  }

  let result
  switch (channel) {
    case CHANNELS.entityInfo:
      result = { kind: 'entity_info', entities: map(text, entityInfo) }
      break
    case CHANNELS.foodMappings: {
      const blocks = map(food, () => map(registryId, i32), 4)
      const items = map(food, () => map(registryId, i32), 4)
      const entityTypes = map(food, () => map(resource, i32), 4)
      const entities = Object.freeze(Array.from({ length: count(MAX_MAP_ENTRIES) }, () => resource(r)))
      if (new Set(entities).size !== entities.length) throw new Error('Duplicate Fossil food entity')
      result = { kind: 'food_mappings', blocks, items, entityTypes, entities }
      break
    }
    case CHANNELS.entityVariants:
      result = { kind: 'entity_variants', entities: map(text, () => map(text, variant)) }
      break
    case CHANNELS.config:
      result = { kind: 'config', integers: map(text, i32, 2048), booleans: map(text, rr => rr.bool(), 2048) }
      break
  }
  r.finish()
  return Object.freeze(result)
}

function fossilSummary (packet) {
  if (packet.kind === 'config') return { integerEntries: Object.keys(packet.integers).length, booleanEntries: Object.keys(packet.booleans).length }
  if (packet.kind === 'food_mappings') {
    const rows = groups => Object.values(groups).reduce((n, next) => n + Object.keys(next).length, 0)
    return { blockEntries: rows(packet.blocks), itemEntries: rows(packet.items),
      entityTypeEntries: rows(packet.entityTypes), entities: packet.entities.length }
  }
  const entities = Object.keys(packet.entities).length
  if (packet.kind === 'entity_info') return { entities }
  return { entities, variants: Object.values(packet.entities).reduce((n, next) => n + Object.keys(next).length, 0) }
}

function createFossilSyncAdapter () {
  let observed = 0
  let snapshots = Object.create(null)
  function observe (channel, payload, report = () => {}) {
    const packet = decodeFossilSync(channel, payload)
    snapshots[packet.kind] = packet
    observed++
    report('fossil_sync_' + packet.kind, { ...fossilSummary(packet), observed })
    return packet
  }
  const handlers = Object.freeze(Object.fromEntries(Object.values(CHANNELS)
    .map(channel => [channel, (payload, report) => observe(channel, payload, report)])))
  return {
    observe, handlers,
    state: () => ({ observed, snapshots: { ...snapshots } }),
    reset () { observed = 0; snapshots = Object.create(null) }
  }
}

module.exports = { CHANNELS, decodeFossilSync, createFossilSyncAdapter }
