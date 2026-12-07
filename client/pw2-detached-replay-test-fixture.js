'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { attachFml3, readSnapshot } = require('./fml3')
const { Reader, integer, list, str, wrap } = require('./codecs')
const { buildPolicy } = require('./policy')
const { PW2_SESSION_COMMANDS } = require('./addons/pw2-session-commands')
const { PW2_DATAPACK_BATCH } = require('./addons/pw2-datapack-batch')
const { createPw2TaCzEntityMappingSession } = require('./addons/pw2-tacz-entity-sync')
const { createPw2TaczTweaksEarlyLogin } = require('./addons/pw2-tacz-tweaks')
const { inventory: stock } = require('../evidence/prehistoric-world-2-9.3.0.json')

const BLOCK = 'minecraft:block_entity_type'
const MELEE = 'lrtactical:melee_type'
const MOA = 'aether:moa_type'
const PROFESSION = 'minecraft:villager_profession'
const AUGMENT = 'backpacked:augment_types'
const ENFORCEMENT = 'twilightforest:enforcement'
const MENU = 'minecraft:menu'
const AE = 'ae2:keytypes'
const FLUID = 'minecraft:fluid'
const FLUID_TYPE = 'forge:fluid_type'
const AETHER_ADVANCEMENT = 'aether:advancement_sound_override'
const RECIPE_SERIALIZERS = 'minecraft:recipe_serializer'
const SOUND_EVENTS = 'minecraft:sound_event'

const catalogLane = [
  { name: AETHER_ADVANCEMENT, option: 'localAetherAdvancementSoundRegistryEvidence',
    getter: 'getLocalAetherAdvancementSoundRegistry', receipt: 'aetherAdvancement', count: 5, keys: ['authority', 'cases'] },
  { name: RECIPE_SERIALIZERS, option: 'localRecipeSerializerRegistryEvidence',
    getter: 'getLocalRecipeSerializerRegistry', receipt: 'recipeSerializers', count: 177, keys: ['authority', 'manifest', 'bodies'] },
  { name: SOUND_EVENTS, option: 'localSoundEventRegistryEvidence',
    getter: 'getLocalSoundEventRegistry', receipt: 'soundEvents', count: 5004, keys: ['authority', 'manifest', 'samples'] }
]

function createPw2DetachedReplayLab (root) {
  const blockCases = [
    'block-entity-chest-data', 'block-entity-chest-chunk',
    'block-entity-vault-data', 'block-entity-vault-chunk'
  ]
  const potionCases = ['vanilla', 'modded', 'empty']
  const inventoryCases = ['content', 'empty', 'cursor', 'modded', 'damaged', 'basket', 'shulker',
    ...potionCases.map(label => 'potion-' + label)]
  const inventory = { channels: new Map(stock.channels.map(([name, version]) => [name, { version }])) }

  function lab (opts, properties = {}) {
    const sent = []; const failures = []
    const client = Object.assign(new EventEmitter(), { version: '1.20.1' }, properties)
    let session
    client.write = (event, packet) => {
      assert.equal(event, 'login_plugin_response')
      const reader = new Reader(packet.data)
      const channel = reader.resource(); const body = reader.bytes()
      reader.finish()
      sent.push({ id: packet.messageId, channel, body, typed: [
        session.getLocalCommandSchema(),
        session.getLocalMobRegistry(MOA),
        session.getLocalMobRegistry(PROFESSION),
        session.getLocalInventoryRegistry('minecraft:item'),
        session.getLocalInventoryRegistry('minecraft:potion'),
        session.getLocalMeleeTypeRegistry(),
        session.getLocalBlockEntityRegistry()
      ], augment: session.getLocalAugmentRegistry(),
      enforcement: session.getLocalEnforcementRegistry(), menu: session.getLocalMenuRegistry(),
      ae: session.getLocalAeKeyRegistry(), fluid: session.getLocalFluidRegistry(),
      aetherAdvancement: session.getLocalAetherAdvancementSoundRegistry(),
      recipeSerializers: session.getLocalRecipeSerializerRegistry(),
      soundEvents: session.getLocalSoundEventRegistry(),
      particleTypes: session.getLocalParticleTypeRegistry(), tinyBirdVariants: session.getLocalTinyBirdVariantRegistry(),
      paintingVariants: session.getLocalPaintingVariantRegistry(), fluidTypes: session.getLocalFluidTypeRegistry(),
      blockCatalog: session.getLocalBlockCatalogRegistry(), entityDataSerializers: session.getLocalEntityDataSerializerRegistry(),
      mobEffects: session.getLocalMobEffectRegistry(), throwableTypes: session.getLocalThrowableTypeRegistry(),
      dwarfRabbitVariants: session.getLocalDwarfRabbitVariantRegistry(), enchantments: session.getLocalEnchantmentRegistry(),
      entityTypes: session.getLocalEntityTypeRegistry() })
    }
    session = attachFml3(client, { policy: buildPolicy(), inventory, onFailure: e => failures.push(e), report () {}, ...opts })
    const emit = (id, data, channel = 'fml:handshake') =>
      client.emit('login_plugin_request', { messageId: id, channel: 'fml:loginwrapper', data: wrap(channel, data) })
    return { sent, failures, session, emit, client }
  }

  function capture (name, max) {
    if (name !== 'ack.txt') assert.match(name, /^[a-z0-9_-]+\.(tsv|bin|nbt)$/)
    const path = join(root, name); const info = statSync(path)
    assert.ok(info.isFile() && info.size > 0 && info.size <= max, name)
    const buffer = readFileSync(path)
    assert.equal(buffer.length, info.size)
    return buffer
  }

  function readMeleeEvidence () {
    return {
      authority: capture('lrt-melee-authority.tsv', 128),
      packSync: capture('lrt-pack-sync.bin', 1024 * 1024)
    }
  }

  function readBlockEvidence () {
    return {
      authority: capture('block-entity-type-authority.tsv', 128 * 1024),
      manifest: capture('block-entity-writer-evidence.tsv', 8 * 1024),
      samples: Object.fromEntries(blockCases.map(name => [name, capture(name + '.bin', 256)]))
    }
  }

  function readMobEvidence () {
    const types = capture('moa-types.tsv', 4096)
    const samples = types.toString('ascii').trimEnd().split('\n').slice(1).map(line => {
      const [name, id,,,,,,, file] = line.split('\t')
      assert.equal(file, 'moa-type-' + Number(id) + '.bin')
      return { name, body: capture(file, 64) }
    })
    const rows = capture('villager-data.tsv', 8192).toString('ascii').trimEnd().split('\n')
    assert.equal(rows.shift(), 'case\tfile\ttype\ttypeId\tprofession\tprofessionId\tlevel')
    return {
      [MOA]: { types, samples },
      [PROFESSION]: {
        types: capture('villager-types.tsv', 4096),
        professions: capture('villager-professions.tsv', 8192),
        samples: rows.map(line => {
          const [, file, type, , name, id, level] = line.split('\t')
          assert.equal(file, 'villager-data-' + Number(id) + '.bin')
          return { name, type, level: Number(level), body: capture(file, 15) }
        })
      }
    }
  }

  function readInventoryEvidence () {
    const packets = Object.fromEntries(inventoryCases.map(label => {
      const file = 'stock-inventory-' + label + '.bin'
      return [file, capture(file, 65536)]
    }))
    return {
      item: { authority: capture('item-authority.tsv', 1048576), manifest: capture('stock-inventory.tsv', 65536), packets },
      potion: { authority: capture('potion-authority.tsv', 65536),
        samples: Object.fromEntries(potionCases.map(label => [label, packets['stock-inventory-potion-' + label + '.bin']])) }
    }
  }

  function stockStart (blockEvidence, options = {}, feedEarly = true) {
    const policy = buildPolicy({ loginOnly: { 'tacz:handshake': '1.0.14', 'tacztweaks:handshake': '2.15' } },
      { loginOnly: { 'tacz:handshake': createPw2TaCzEntityMappingSession, 'tacztweaks:handshake': createPw2TaczTweaksEarlyLogin } })
    const f = lab({ policy, localDatapackBatch: PW2_DATAPACK_BATCH,
      localBlockEntityRegistryEvidence: blockEvidence, ...options })
    if (!feedEarly) return f
    f.emit(0, capture('early-tacz.bin', 400), 'tacz:handshake')
    f.emit(1, capture('early-tacz-tweaks.bin', 443), 'tacztweaks:handshake')
    f.emit(2, capture('early-fml-modlist.bin', 65536))
    assert.deepEqual(f.failures, [])
    return f
  }

  function frames () {
    const rows = capture('requirements.tsv', 65536).toString('ascii').trimEnd().split('\n')
      .map(r => r.split('\t')).filter(r => r[0] === 'registry-frame')
    assert.equal(rows.length, 28)
    assert.equal(new Set(rows.map(([, name]) => name)).size, rows.length)
    return rows.map(([, name, bytes], i) => {
      const body = capture('forge-registry-' + (i + 1) + '.bin', 1048576)
      assert.equal(body.length, Number(bytes))
      const r = new Reader(body)
      assert.equal(r.count(), 3); assert.equal(r.resource(), name)
      return { ordinal: i + 1, id: i + 3, body, name }
    })
  }

  function ack (f, frame, before) {
    assert.deepEqual(f.failures, [])
    assert.equal(f.sent.length, before + 1)
    const { id, channel, body } = f.sent.at(-1)
    assert.deepEqual([id, channel, body], [frame.id, 'fml:handshake', integer(99)])
  }

  function swapFirstIds (body, duplicate = false) {
    const r = new Reader(body); r.count(); r.resource(); assert.equal(r.bool(), true); r.count(50000)
    r.resource(); const startA = r.pos; r.count(0x7fffffff); const endA = r.pos
    r.resource(); const startB = r.pos; r.count(0x7fffffff); const endB = r.pos
    assert.notDeepEqual(body.subarray(startA, endA), body.subarray(startB, endB))
    if (duplicate) return Buffer.concat([body.subarray(0, startB), body.subarray(startA, endA), body.subarray(endB)])
    return Buffer.concat([body.subarray(0, startA), body.subarray(startB, endB),
      body.subarray(endA, startB), body.subarray(startA, endA), body.subarray(endB)])
  }

  function readAugmentEvidence () {
    const { PW2_AUGMENT_SPECIMENS, PW2_AUGMENT_MAX_BODY } = require('./pw2-backpacked-augment')
    return {
      authority: capture('augment-authority.tsv', 2048),
      manifest: capture('augment-samples.tsv', 4096),
      samples: Object.fromEntries(PW2_AUGMENT_SPECIMENS.map(name => [name, capture(name + '.bin', PW2_AUGMENT_MAX_BODY)]))
    }
  }

  function orderedLab (options, feedEarly = true) {
    return stockStart(readBlockEvidence(), {
      localSessionCommands: PW2_SESSION_COMMANDS,
      localMobRegistryEvidence: readMobEvidence(),
      localInventoryRegistryEvidence: readInventoryEvidence(),
      localMeleeTypeRegistryEvidence: readMeleeEvidence(),
      localAugmentRegistryEvidence: readAugmentEvidence(),
      localEnforcementRegistryEvidence: enforcementEvidence(),
      localMenuRegistryEvidence: menuEvidence(),
      ...options
    }, feedEarly)
  }

  function enforcementEvidence () {
    return {
      authority: capture('tf-enforcement-authority.tsv', 256),
      restrictions: capture('tf-enforcement-restrictions.tsv', 2048),
      nbt: capture('twilight-registries.nbt', 64 * 1024)
    }
  }

  function menuEvidence () {
    return {
      authority: capture('menu-types-authority.tsv', 16 * 1024),
      manifest: capture('menu-types-samples.tsv', 64 * 1024),
      bodies: capture('menu-types-bodies.bin', 64 * 1024)
    }
  }

  function readAeEvidence () {
    const { PW2_AE_KEY_SPECIMENS, PW2_AE_KEY_MAX_AUTHORITY,
      PW2_AE_KEY_MAX_MANIFEST, PW2_AE_KEY_MAX_BODY } = require('./pw2-ae-key-types')
    return {
      authority: capture('ae-key-authority.tsv', PW2_AE_KEY_MAX_AUTHORITY),
      manifest: capture('ae-key-samples.tsv', PW2_AE_KEY_MAX_MANIFEST),
      samples: Object.fromEntries(PW2_AE_KEY_SPECIMENS.map(name => [name, capture(name, PW2_AE_KEY_MAX_BODY)]))
    }
  }

  function readFluidEvidence (queue) {
    const { MAX_FRAME_BYTES, MAX_RELATIONS_BYTES } = require('./addons/pw2-fluid-registries')
    const { PW2_FLUID_AUTHORITY_MAX_BYTES } = require('./pw2-fluid-session-witness')
    const position = name => queue.find(frame => frame.name === name).ordinal
    return {
      fluidFrame: capture('forge-registry-' + position(FLUID) + '.bin', MAX_FRAME_BYTES),
      fluidTypeFrame: capture('forge-registry-' + position(FLUID_TYPE) + '.bin', MAX_FRAME_BYTES),
      relations: capture('forge-fluid-relations.tsv', MAX_RELATIONS_BYTES),
      authority: capture('forge-fluid-authority.tsv', PW2_FLUID_AUTHORITY_MAX_BYTES)
    }
  }

  function readEvidence (queue) {
    return { localAeKeyRegistryEvidence: readAeEvidence(), localFluidRegistryEvidence: readFluidEvidence(queue) }
  }

  function frameSnapshot (frame) {
    const r = new Reader(frame.body)
    assert.equal(r.count(), 3)
    assert.equal(r.resource(), frame.name)
    assert.equal(r.bool(), true)
    return readSnapshot(r)
  }

  function assertNativeView (view, frame, count) {
    assert.ok(Object.isFrozen(view))
    assert.equal(view.registry, frame.name)
    assert.equal(view.count, count)
    const { entries } = frameSnapshot(frame)
    assert.equal(entries.size, count)
    for (const [name, id] of entries) {
      const row = view.getByName(name)
      assert.ok(row && Object.isFrozen(row))
      assert.equal(row, view.getById(id))
    }
    return entries
  }

  function progress (f, queue) {
    for (const frame of queue) {
      const n = f.sent.length
      f.emit(frame.id, frame.body)
      ack(f, frame, n)
    }
  }

  function refused (f, frame, { body = frame.body, id = frame.id, message, code } = {}) {
    const n = f.sent.length
    f.emit(id, body)
    assert.equal(f.sent.length, n)
    assert.equal(f.failures.length, 1)
    if (code) assert.equal(f.failures[0].code, code)
    if (message) assert.match(f.failures[0].message, message)
    f.emit(frame.id + 100, frame.body)
    assert.equal(f.sent.length, n)
  }

  function absentSnapshot (name) {
    return Buffer.concat([integer(3), str(name), Buffer.of(0)])
  }

  function readCatalogEvidence (end) {
    const out = {}
    if (end >= 0) {
      const { PW2_AETHER_ADVANCEMENT_SOUND_MAX_AUTHORITY, PW2_AETHER_ADVANCEMENT_SOUND_MAX_CASES } =
        require('./pw2-aether-advancement-sound')
      out[catalogLane[0].option] = {
        authority: capture('aether-advancement-sound-authority.tsv', PW2_AETHER_ADVANCEMENT_SOUND_MAX_AUTHORITY),
        cases: capture('aether-advancement-sound-cases.tsv', PW2_AETHER_ADVANCEMENT_SOUND_MAX_CASES)
      }
    }
    if (end >= 1) {
      const { PW2_RECIPE_SAMPLE_FILES, PW2_RECIPE_AUTHORITY_MAX, PW2_RECIPE_SAMPLES_MAX, PW2_RECIPE_BODY_MAX } =
        require('./pw2-recipe-serializer')
      out[catalogLane[1].option] = {
        authority: capture('recipe-serializer-authority.tsv', PW2_RECIPE_AUTHORITY_MAX),
        manifest: capture('recipe-serializer-samples.tsv', PW2_RECIPE_SAMPLES_MAX),
        bodies: Object.fromEntries(PW2_RECIPE_SAMPLE_FILES.map(name => [name, capture(name, PW2_RECIPE_BODY_MAX)]))
      }
    }
    if (end >= 2) {
      const { PW2_SOUND_SPECIMENS, PW2_SOUND_AUTHORITY_MAX, PW2_SOUND_MANIFEST_MAX, PW2_SOUND_BODY_MAX } =
        require('./addons/pw2-stock-sound-authority')
      out[catalogLane[2].option] = {
        authority: capture('stock-sound-authority.tsv', PW2_SOUND_AUTHORITY_MAX),
        manifest: capture('stock-sound.tsv', PW2_SOUND_MANIFEST_MAX),
        samples: Object.fromEntries(PW2_SOUND_SPECIMENS.map(name => [name, capture(name, PW2_SOUND_BODY_MAX)]))
      }
    }
    return out
  }

  function readPtbpEvidence () {
    const p = require('./pw2-particle-type')
    const t = require('./pw2-tf-tiny-bird-variant')
    const w = require('./pw2-painting-variant')
    const captureSpecimens = (files, bound) => Object.fromEntries(files.map(name => [name, capture(name, bound)]))
    return {
      localParticleTypeRegistryEvidence: {
        authority: capture('particle-type-authority.tsv', p.PW2_PARTICLE_TYPE_AUTHORITY_MAX),
        manifest: capture('particle-type-samples.tsv', p.PW2_PARTICLE_TYPE_SAMPLES_MAX),
        bodies: captureSpecimens(p.PW2_PARTICLE_TYPE_SAMPLE_FILES, p.PW2_PARTICLE_TYPE_BODY_MAX)
      },
      localTinyBirdVariantRegistryEvidence: {
        manifest: capture('tf-tiny-bird-variants.tsv', t.PW2_TF_TINY_BIRD_VARIANT_MAX_MANIFEST),
        samples: captureSpecimens(t.PW2_TF_TINY_BIRD_VARIANT_FILES, t.PW2_TF_TINY_BIRD_VARIANT_MAX_BODY)
      },
      localPaintingVariantRegistryEvidence: {
        manifest: capture('pw2-painting-variants.tsv', w.PW2_PAINTING_VARIANT_MAX_MANIFEST),
        bodies: capture('pw2-painting-variant-data.bin', w.PW2_PAINTING_VARIANT_MAX_BODIES)
      },
      localFluidTypeRegistryReplay: true
    }
  }

  function readBlockSerializerEvidence () {
    const b = require('./pw2-block-catalog')
    const e = require('./pw2-entity-data-serializer')
    return {
      localBlockCatalogRegistryEvidence: {
        authority: capture('block-catalog-authority.tsv', b.PW2_BLOCK_CATALOG_AUTHORITY_MAX),
        stateMap: capture('block-catalog-state-map.tsv', b.PW2_BLOCK_CATALOG_STATE_MAP_MAX),
        manifest: capture('block-catalog-samples.tsv', b.PW2_BLOCK_CATALOG_SAMPLES_MAX),
        bodies: Object.fromEntries(b.PW2_BLOCK_CATALOG_SAMPLE_FILES.map(file => [file, capture(file, b.PW2_BLOCK_CATALOG_BODY_MAX)]))
      },
      localEntityDataSerializerRegistryEvidence: {
        authority: capture('pw2-entity-serializer-authority.tsv', e.PW2_ENTITY_DATA_SERIALIZER_MAX_AUTHORITY),
        manifest: capture('pw2-entity-serializer-samples.tsv', e.PW2_ENTITY_DATA_SERIALIZER_MAX_MANIFEST),
        bodies: capture('pw2-entity-serializer-data.bin', e.PW2_ENTITY_DATA_SERIALIZER_MAX_BODIES)
      }
    }
  }


  function readFinalRegistryEvidence () {
    const keys = [
      'localMobEffectRegistryEvidence', 'localThrowableTypeRegistryEvidence', 'localDwarfRabbitVariantRegistryEvidence',
      'localEnchantmentRegistryEvidence', 'localEntityTypeRegistryEvidence'
    ]
    const specimens = (files, max) => Object.fromEntries(files.map(file => [file, capture(file, max)]))
    const out = {}
    const m = require('./pw2-mob-effect')
    out[keys[0]] = {
      authority: capture('pw2-mob-effect-authority.tsv', m.PW2_MOB_EFFECT_MAX_AUTHORITY),
      manifest: capture('pw2-mob-effect-samples.tsv', m.PW2_MOB_EFFECT_MAX_MANIFEST),
      bodies: capture('pw2-mob-effect-data.bin', m.PW2_MOB_EFFECT_MAX_BODIES)
    }
    const t = require('./pw2-throwable-type')
    out[keys[1]] = {
      authority: capture('throwable-type-authority.tsv', t.PW2_THROWABLE_TYPE_AUTHORITY_MAX),
      manifest: capture('throwable-type-samples.tsv', t.PW2_THROWABLE_TYPE_SAMPLES_MAX),
      packSync: capture('throwable-type-pack-sync.bin', t.PW2_THROWABLE_TYPE_PACK_BYTES)
    }
    const r = require('./pw2-tf-dwarf-rabbit-variant')
    out[keys[2]] = {
      manifest: capture('tf-dwarf-rabbit-variants.tsv', r.PW2_TF_DWARF_RABBIT_VARIANT_MAX_MANIFEST),
      samples: specimens(r.PW2_TF_DWARF_RABBIT_VARIANT_FILES, r.PW2_TF_DWARF_RABBIT_VARIANT_MAX_BODY)
    }
    const n = require('./pw2-enchantment')
    out[keys[3]] = {
      authority: capture('enchantment-authority.tsv', n.PW2_ENCHANTMENT_AUTHORITY_MAX),
      manifest: capture('enchantment-samples.tsv', n.PW2_ENCHANTMENT_SAMPLES_MAX),
      bodies: specimens(n.PW2_ENCHANTMENT_SAMPLE_FILES, n.PW2_ENCHANTMENT_BODY_MAX)
    }
    const e = require('./pw2-entity-type')
    out[keys[4]] = {
      authority: capture('pw2-entity-type-authority.tsv', e.PW2_ENTITY_TYPE_MAX_AUTHORITY),
      manifest: capture('pw2-entity-type-samples.tsv', e.PW2_ENTITY_TYPE_MAX_MANIFEST),
      bodies: capture('pw2-entity-type-data.bin', e.PW2_ENTITY_TYPE_MAX_BODIES)
    }
    return out
  }

  return { lab, capture, orderedLab, stockStart, frames, readEvidence, readCatalogEvidence, readPtbpEvidence,
    readBlockSerializerEvidence, readFinalRegistryEvidence, assertNativeView,
    frameSnapshot, ack, progress, refused, absentSnapshot, swapFirstIds, readInventoryEvidence, menuEvidence, readAeEvidence, readFluidEvidence }
}
module.exports = { createPw2DetachedReplayLab, catalogLane, BLOCK, MELEE, MOA, PROFESSION, AUGMENT, ENFORCEMENT, MENU,
  AE, FLUID, FLUID_TYPE, AETHER_ADVANCEMENT, RECIPE_SERIALIZERS, SOUND_EVENTS }
