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

test('Framework tracker is opt-in, strictly bounded and independent of registry indices', () => {
  const extended = createPw2FrameworkPlayDecoder(testRegistry, { tracker: true })
  assert.throws(() => createPw2FrameworkPlayDecoder(testRegistry, { tracker: 1 }))
  const challenges = ['cogwheel', 'bamboo_basket', 'turtle_shell', 'cardboard_box', 'piglin_pack', 'wandering_bag',
    'trash_can', 'rocket', 'mini_chest', 'end_crystal', 'sheep_plush', 'honey_jar'].map(v => 'backpacked:' + v)
  const all = [...challenges, 'backpacked:standard', 'backpacked:classic', 'backpacked:vintage']
  const int = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
  const utf = s => Buffer.concat([Buffer.of(0, s.length), Buffer.from(s)])
  const named = (type, name) => Buffer.concat([Buffer.of(type), utf(name)])
  // Alternate root and entry field order from the retained original writer.
  const body = (unlock = [], progress = challenges) => Buffer.concat([
    named(10, ''), named(9, 'UnlockedBackpacks'), Buffer.of(unlock.length ? 8 : 0), int(unlock.length), ...unlock.map(utf),
    named(9, 'ProgressTrackers'), Buffer.of(10), int(progress.length),
    ...progress.flatMap((id, n) => [named(10, 'Data'), named(3, 'Count'), int(n), Buffer.of(0), named(8, 'Id'), utf(id), Buffer.of(0)]),
    Buffer.of(0)
  ])
  const one = tag => Buffer.concat([Buffer.of(1, 42, 1, 4), tag])
  const full = body(all)
  assert.equal(full.length, 990)
  assert.throws(() => read(one(full)), /Oversized/)
  const result = extended(Buffer.concat([Buffer.of(1, 42, 3, 0, 1, 4), full, Buffer.of(8, 2)]))
  const tracker = result.entries[1].value
  full.fill(0)
  assert.deepEqual(tracker.progress, challenges.map((id, count) => ({ id, count })))
  assert.deepEqual(tracker.unlocked, all)
  assert.equal(result.entries[0].value, 1)
  assert.equal(result.entries[2].value, 2)
  assert.ok(Object.isFrozen(tracker.progress[0]) && Object.isFrozen(tracker.unlocked))
  assert.deepEqual(extended(one(body())).entries[0].value.unlocked, [])
  for (const invalid of [body(['backpacked:fake']), body([all[0], all[0]]), body([...all, all[0]]),
    body([], challenges.slice(1)), body([], [...challenges.slice(1), challenges[1]]), body([], [...challenges.slice(1), 'backpacked:classic']),
    Buffer.of(10, 0, 0, 0), Buffer.of(0), Buffer.concat([body(), Buffer.of(0)])]) assert.throws(() => extended(one(invalid)))
  const bad = body()
  bad.writeInt32BE(0x7fffffff, bad.indexOf('UnlockedBackpacks') + 'UnlockedBackpacks'.length + 1)
  assert.throws(() => extended(one(bad)))
  assert.throws(() => extended(Buffer.concat([Buffer.of(1, 42, 2, 4), body(), Buffer.of(4), body()])), /Repeated/)
  assert.throws(() => extended(Buffer.concat([Buffer.of(1, 42, 2, 4), body(), Buffer.of(9, 1)])), /Inconsistent/)
  assert.throws(() => extended(Buffer.of(1, 42, 1, 5, 0)), /unlockable_backpack_slots/)
  assert.throws(() => extended(Buffer.concat([Buffer.of(1), Buffer.alloc(1374)])), /Oversized/)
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
  const extended = createPw2FrameworkPlayDecoder(registry, { tracker: true })
  const item = extended(tracker).entries[0]
  assert.equal(item.name, 'backpacked:unlock_tracker')
  assert.deepEqual(item.value.unlocked, [])
  const catalog = require('./pw2-backpacked').decodePw2BackpackedCatalog(captured('backpacked.bin'))
  assert.deepEqual(item.value.progress.map(row => row.id).sort(), catalog.ids.filter(id => catalog.lookup(id).hasUnlockChallenge))
  assert.ok(item.value.progress.every(row => row.count === 0))
  for (let n = 0; n < tracker.length; n++) assert.throws(() => extended(tracker.subarray(0, n)))
  const batch = captured('framework-play-entity-batch.bin')
  const combined = Buffer.concat([Buffer.of(1, 0x80, 0x20, 5), tracker.subarray(4), batch.subarray(4)])
  assert.deepEqual(extended(combined).entries, [item, ...real(batch).entries])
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
