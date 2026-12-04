'use strict'
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EFFECTS_REGISTRY, POTIONS_REGISTRY, ENCHANTMENTS_REGISTRY, createPackEffects } = require('./pack-effects')
const snapshot = values => ({ entries: new Map(values), aliases: new Map(), overrides: new Map(), blocked: [] })

test('resolves an exact modded numeric effect ID and maintains bounded add / remove / destroy state', () => {
  const client = new EventEmitter()
  const observer = createPackEffects({ maxTracked: 2 })
  observer.installers[EFFECTS_REGISTRY](snapshot([['tetra:bleeding', 0], ['minecraft:speed', 1]]), client)
  const effect = (entityId, effectId, duration = -1) =>
    client.emit('entity_effect', { entityId, effectId, amplifier: 3, duration, hideParticles: 5 })
  effect(1, 0)
  assert.deepEqual(observer.effectState().effects[0], {
    entityId: 1, effectId: 0, name: 'tetra:bleeding', amplifier: 3, duration: -1,
    infinite: true, ambient: true, particles: false, icon: true, factor: null
  })
  effect(1, 1)
  effect(2, 0)
  assert.deepEqual(observer.effectState().effects.map(e => e.name), ['minecraft:speed', 'tetra:bleeding'])
  assert.equal(observer.effectState().evictions, 1)
  client.emit('remove_entity_effect', { entityId: 1, effectId: 1 })
  client.emit('entity_destroy', { entityIds: [2] })
  assert.equal(observer.effectState().effects.length, 0)
  effect(2, 1)
  client.emit('respawn', {})
  assert.equal(observer.effectState().effects.length, 0)
})

test('registry shape is strict and factor data uses a typed projection', () => {
  const client = new EventEmitter()
  const observer = createPackEffects()
  observer.installers[POTIONS_REGISTRY](snapshot([['alexsmobs:knockback_resistance', 43]]))
  observer.installers[ENCHANTMENTS_REGISTRY](snapshot([['alexsmobs:straddle_jump', 39]]))
  assert.throws(() => observer.installers[EFFECTS_REGISTRY](snapshot([['tetra:bleeding', 0], ['minecraft:speed', 0]]), client), /duplicate/i)
  observer.installers[EFFECTS_REGISTRY](snapshot([['minecraft:darkness', 33]]), client)
  assert.equal(observer.idFor(POTIONS_REGISTRY, 'alexsmobs:knockback_resistance'), 43)
  assert.equal(observer.nameFor(ENCHANTMENTS_REGISTRY, 39), 'alexsmobs:straddle_jump')
  client.emit('entity_effect', { entityId: 14, effectId: 33, amplifier: 0, duration: 10, hideParticles: 6,
    factorCodec: { type: 'compound', value: { padding_duration: { type: 'int', value: 8 } } } })
  assert.equal(observer.effectState().effects[0].factor.factor_target, 1)
  assert.throws(() => client.emit('remove_entity_effect', { entityId: 14, effectId: 9000 }), /mapped/)
})

test('ordinary Minecraft 1.20.1 PLAY codec preserves ID zero and infinite duration', () => {
  const protocol = require('minecraft-protocol')
  const decoder = protocol.createDeserializer({ state: 'play', isServer: false, version: '1.20.1' })
  const client = new EventEmitter()
  const effects = createPackEffects()
  effects.installers[EFFECTS_REGISTRY](snapshot([['tetra:bleeding', 0]]), client)
  for (const hex of ['6c7b0002ffffffff0f0700', '3f7b00']) {
    const { data } = decoder.parsePacketBuffer(Buffer.from(hex, 'hex'))
    client.emit(data.name, data.params)
    if (data.name === 'entity_effect') assert.deepEqual(effects.effectState().effects.map(e => [e.name, e.duration]), [['tetra:bleeding', -1]])
  }
  assert.equal(effects.effectState().effects.length, 0)
})
