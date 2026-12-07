'use strict'

const { strict: assert } = require('node:assert')
const fs = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { Reader, integer, str } = require('../codecs')
const { createPw2FrameworkPlayDecoder } = require('./pw2-framework-play')
const { decodeFrameworkConfig } = require('./pw2-framework')

const integerSerializer = 'com.mrcrayfish.framework.api.sync.Serializers$4'
// Intentionally exercise this hypothetical local ordering, not a default
// runtime declaration. Original-writer captures are checked independently.
const testRegistry = `0 minecraft:player backpacked:selected_backpack SELF_ONLY ${integerSerializer}
1 minecraft:player backpacked:backpack NONE com.mrcrayfish.framework.api.sync.Serializers$13
2 minecraft:player backpacked:backpacks NONE com.mrcrayfish.backpacked.common.CustomDataSerializers$3
3 minecraft:player backpacked:cosmetic_backpack ALL com.mrcrayfish.backpacked.common.CustomDataSerializers$1
4 minecraft:player backpacked:unlock_tracker SELF_ONLY com.mrcrayfish.backpacked.data.unlock.UnlockTracker$Serializer
5 minecraft:player backpacked:unlockable_backpack_slots NONE com.mrcrayfish.backpacked.common.backpack.UnlockableSlots$1
6 minecraft:wandering_trader backpacked:trader_pickpocketing TRACKING_ONLY com.mrcrayfish.backpacked.data.pickpocket.TraderPickpocketing$Serializer
7 minecraft:player backpacked:immortal_cooldown SELF_ONLY ${integerSerializer}
8 minecraft:player backpacked:backpack_scale ALL ${integerSerializer}
9 refurbished_furniture:seat refurbished_furniture:lock_yaw TRACKING_ONLY com.mrcrayfish.framework.api.sync.Serializers$1
`
const read = createPw2FrameworkPlayDecoder(testRegistry)

test('Framework play requires exact independently obtained local registration inventory', () => {
  for (const bad of [null, '', testRegistry + 'extra data', testRegistry.slice(0, -70), testRegistry.repeat(2),
    testRegistry.replace('1 minecraft:', '0 minecraft:'), testRegistry.replace('0 minecraft:', '00 minecraft:'),
    testRegistry.replace('SELF_ONLY', 'TRACKING_ONLY'), testRegistry.replace(integerSerializer, integerSerializer + '1'),
    testRegistry.replace('9 refurbished_', '8 refurbished_'), testRegistry.replace('backpacked:backpacks', 'backpacked:selected_backpack')]) {
    assert.throws(() => createPw2FrameworkPlayDecoder(bad), /PW2 Framework registry/)
  }
})

test('Framework play decodes bounded typed entity updates without retaining input', () => {
  const selected = Buffer.from([1, 42, 1, 0, 255, 255, 255, 255, 15])
  const result = read(selected)
  assert.deepEqual(result, { type: 'entity', entityId: 42, entityClass: 'minecraft:player',
    entries: [{ name: 'backpacked:selected_backpack', value: -1 }] })
  assert.ok(Object.isFrozen(result.entries[0]))
  selected.fill(0)
  assert.equal(result.entries[0].value, -1)
  const cosmetic = Buffer.concat([Buffer.from([1, 42, 2, 3, 1, 1]), str('backpacked:classic'), Buffer.from([0, 1, 8, 127])])
  assert.deepEqual(read(cosmetic).entries, [
    { name: 'backpacked:cosmetic_backpack', value: { cosmetic: 'backpacked:classic', showWithElytra: false, showEffects: true } },
    { name: 'backpacked:backpack_scale', value: 127 }])
  assert.deepEqual(read(Buffer.from([1, 42, 1, 6, 1, 0, 1])).entries[0].value,
    { initialized: true, equippedBackpack: false, spawnedLoot: true })
})

test('Framework play refuses unknown, mixed-class, duplicate, oversized or malformed entity values', () => {
  for (const bad of [[0, 42], [3, 42], [129, 0, 42], [1, 42, 0], [1, 42, 8], [1, 42, 1, 90],
    [1, 42, 1, 9, 2], [1, 42, 1, 9, 1, 0], [1, 42, 2, 0, 0, 9, 1], [1, 42, 2, 9, 1, 9, 1],
    [1, 42, 1, 0, 128, 0], [1, 42, 1, 0, 255, 255, 255, 255, 16], [1, 42, 1, 3, 1, 1, 2, 0xff, 0xff, 0, 0],
    [1, 42, 1, 3, 1, 1, 0x81, 2]]) assert.throws(() => read(Buffer.from(bad)))
  assert.throws(() => read(Buffer.concat([Buffer.from([1]), Buffer.alloc(384)])), /Oversized/)
  assert.throws(() => read(Buffer.from([1, 42, 1, 4, 10, 0, 0, 0])), /unlock_tracker/)
  assert.throws(() => read(Buffer.from([1, 42, 1, 1, 0])), /backpacked:backpack/)
  assert.throws(() => read(Buffer.concat([Buffer.from([2]), str('unregistered:sample'), integer(0)])), /Unregistered/)
  assert.throws(() => read(Buffer.concat([Buffer.from([2]), str('backpacked:server'), integer(0)])), /contents/)
})

const capture = process.env.OMNI_PW2_POST_LOGIN_FRAME_DIR
const captured = file => fs.readFileSync(join(capture, file))

test('Framework exact pack original registered play writers (optional retained stock boot capture)', { skip: !capture }, () => {
  const registry = captured('framework-play-entity-registry.txt').toString('ascii')
  const real = createPw2FrameworkPlayDecoder(registry)
  const expectedSamples = [
    ['backpacked:selected_backpack', 0],
    ['backpacked:cosmetic_backpack', null],
    ['backpacked:trader_pickpocketing', { initialized: false, equippedBackpack: false, spawnedLoot: false }],
    ['backpacked:immortal_cooldown', 0],
    ['backpacked:backpack_scale', 0],
    ['refurbished_furniture:lock_yaw', false]
  ]
  const observed = Object.fromEntries(registry.trimEnd().split('\n').map(line => {
    const [id, , name] = line.split(' ')
    return [name, id]
  }))
  for (const [name, value] of expectedSamples) {
    const frame = captured('framework-play-entity-' + observed[name] + '.bin')
    const decoded = real(frame)
    assert.equal(decoded.entityId, 4096)
    assert.deepEqual(decoded.entries, [{ name, value }])
    for (let n = 0; n < frame.length; n++) assert.throws(() => real(frame.subarray(0, n)))
  }
  const tracker = captured('framework-play-entity-' + observed['backpacked:unlock_tracker'] + '.bin')
  assert.throws(() => real(tracker), /unlock_tracker|Oversized/)
  assert.throws(() => real(tracker.subarray(0, 5)), /unlock_tracker/)
  assert.equal(real(captured('framework-play-entity-batch.bin')).entries.length, 4)
  assert.deepEqual(real(captured('framework-play-cosmetic-present.bin')).entries[0].value,
    { cosmetic: 'backpacked:classic', showWithElytra: true, showEffects: false })
  for (const config of ['backpacked.server', 'backpacked.backpack', 'backpacked.augments', 'refurbished_furniture.server']) {
    const frame = captured('framework-play-config-' + config + '.bin')
    const r = new Reader(frame)
    assert.equal(r.count(), 2)
    const packet = real(frame)
    const login = Buffer.from(frame)
    login[0] = 3
    assert.equal(packet.type, 'config')
    assert.equal(packet.name, config.replace('.', ':'))
    assert.equal(packet.settings, decodeFrameworkConfig(login).settings)
    const changed = Buffer.from(frame)
    changed[changed.length - 1] ^= 1
    assert.throws(() => real(changed), /Unrecognized/)
  }
})
