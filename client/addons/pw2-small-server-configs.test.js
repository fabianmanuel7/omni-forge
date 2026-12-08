'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createPw2SmallServerConfigs: create } = require('./pw2-small-server-configs')
const [charge, lost, xp] = ['charginggadgets-server.toml', 'lost_aether_content-server.toml', 'xptome-server.toml']
const corpse = 'corpse-server.toml'
const quarry = 'quarryplus-server.toml'
const inventorySorter = 'inventorysorter-server.toml'
const lrt = 'lrtactical-server.toml'
const toms = 'toms_storage-server.toml'
const elevator = 'elevatorid-server.toml'
const adapters = create().handlers.configurationFiles
const load = (name, str) => adapters[name].load(Buffer.from(str))
const energy = value => '[general]\nchargerMaxEnergy = ' + value
const animal = a => '["Animal Tweaks"]\nmutation_animal_sounds = ' + a + '\nmutation_wing_colors = false'
const book = (max, rate) => 'store_until_previous_level=true\nretrieve_xp_orbs=false\n' +
  'retrieval_percentage=' + rate + '\nretrieve_until_next_level=true\nmax_xp=' + max
const invalid = /Invalid or unsupported PW2 server config/

test('nine exact stable versioned config readers only, no session-shared values or gameplay claims', () => {
  assert.deepEqual(create().profile, { configurationFiles: { [charge]: '1.11.0', [lost]: '1.2.3', [xp]: '2.2.1', [elevator]: '1.20.1-1.9.2-forge', [toms]: '1.7.1', [lrt]: '0.4.4', [corpse]: '1.20.1-1.0.23', [quarry]: '1201.1.136', [inventorySorter]: '23.0.11' } })
  assert.deepEqual(Object.keys(create().handlers), ['configurationFiles'])
  assert.equal(adapters[charge].load, create().handlers.configurationFiles[charge].load)
  assert.equal(adapters['forge-server.toml'], undefined)
  assert.throws(() => { adapters[charge].load = () => null }, TypeError)
  const first = load(charge, energy(7))
  assert.throws(() => { first.general.chargerMaxEnergy = 1 }, TypeError)
  assert.notEqual(first, load(charge, energy(7)))
  assert.throws(() => load(charge, energy(9) + '\nextra=true'), invalid)
  assert.deepEqual(first, { general: { chargerMaxEnergy: 7 } })
})

test('complete exact data within the native scalar ranges; operator values, key order, CRLF and comments', () => {
  for (const [input, expected] of [['0', 0], ['-0', 0], ['2_147_483_647', 2147483647]]) {
    assert.deepEqual(load(charge, '# batería\r\n' + energy(input).replaceAll('\n', '\r\n') + ' # any\t\r\n'),
      { general: { chargerMaxEnergy: expected } })
  }
  assert.deepEqual(load(lost, animal('true')), { 'Animal Tweaks': { mutation_animal_sounds: true, mutation_wing_colors: false } })
  for (const [max, frac, number] of [['1', '+0.0', 0], ['2147483647', '1e0', 1], ['+20', '1.25E-1', 0.125]]) {
    assert.deepEqual(load(xp, book(max, frac)), { max_xp: Number(max), retrieval_percentage: number,
      retrieve_until_next_level: true, retrieve_xp_orbs: false, store_until_previous_level: true })
  }
})

test('reject malformed, missing, duplicate or additional fields/sections; never include operator values in errors', () => {
  for (const [name, input] of [
    [charge, 'chargerMaxEnergy=3'], [charge, '[general]'], [charge, energy(1) + '\n[general]'],
    [charge, energy(1) + '\nunknown=2'], [charge, '[wrong]\nchargerMaxEnergy=1'],
    [lost, animal('true') + '\nmutation_animal_sounds=false'], [lost, animal('true') + '\n[other]'],
    [lost, animal('"true"')], [lost, animal('1')], [lost, '["Animal Tweaks"]\nmutation_animal_sounds=true'],
    [xp, book(1, '0.5') + '\n__proto__=true'], [xp, book(1, '0.5') + '\nconstructor=1'],
    [xp, '[root]\n' + book(1, '0.5')], [xp, book(1, '0.5') + '\na.b=3'],
    [charge, energy(1) + '\u2028'], [charge, energy('1\r#bare-cr')], [charge, '\uFEFF' + energy(1)],
    [lost, animal('true') + '\n#\x00'], [charge, energy('not_to_log')]
  ]) { assert.throws(() => load(name, input), { message: invalid.source }) }
})

test('reject numeric type confusion, overflow, malformed syntax and resource overages', () => {
  for (const bad of ['-1', '1.0', '1e0', '01', '2147483648', 'true', '0xFF', '1__0', '1_', '"1"']) {
    assert.throws(() => load(charge, energy(bad)), invalid)
  }
  for (const bad of ['0', '1.0', '2147483648', '-1', '9'.repeat(65)]) assert.throws(() => load(xp, book(bad, '0.0')), invalid)
  for (const bad of ['0', '1', '1.1', '-0.1', 'nan', '+inf', '1e9999', '0.', '.0', '0.0e', '0.5 0.2']) {
    assert.throws(() => load(xp, book(1, bad)), invalid)
  }
  for (const value of [null, 2, Buffer.alloc(0), Buffer.alloc(8193), Buffer.from([0xc3, 0x28]),
    Buffer.from('\n'.repeat(128) + energy(1)), Buffer.from('#' + 'a'.repeat(2048) + '\n' + energy(1))]) {
    assert.throws(() => adapters[charge].load(value), invalid)
  }
})

const elevatorDoc = (range, points) => '[General]\nsameColor=false\nrange=' + range +
  '\nprecisionTarget=true\nmobSpawn=false\nresetPitchNormal=true\nresetPitchDirectional=false' +
  '\nuseXP=true\nXPPointsAmount=' + points
test('ElevatorID preserves all eight typed config values, without actions', () => {
  const a = load(elevator, elevatorDoc('3', '1')).General
  assert.deepEqual(a, { sameColor: false, range: 3, precisionTarget: true, mobSpawn: false,
    resetPitchNormal: true, resetPitchDirectional: false, useXP: true, XPPointsAmount: 1 })
  assert.deepEqual(load(elevator, elevatorDoc('4_064', '2147483647')).General,
    { ...a, range: 4064, XPPointsAmount: 2147483647 })
  for (const value of ['2', '4065', '3.0', '03', 'true']) assert.throws(() => load(elevator, elevatorDoc(value, '1')), invalid)
  for (const value of ['0', '2147483648', '1.0', 'false']) assert.throws(() => load(elevator, elevatorDoc('3', value)), invalid)
  assert.throws(() => load(elevator, elevatorDoc('3', '1') + '\n[General]'), invalid)
})

const tomsGood = { inventoryConnectorRange: 17, onlyTrimsConnect: true, invCableConnectorMaxScanSize: 123456,
  wirelessReach: 7, advWirelessRange: 503, wirelessTermBeaconLvl: -1, wirelessTermBeaconLvlDim: 0,
  invLinkBeaconLvl: 1, invLinkBeaconLvlDim: 4, invDupScanSize: 532 }
const tomsDoc = obj => Object.entries(obj).map(([k, v]) => k + '=' + v).join('\n')
test('Tom’s original SERVER projection contains the 10 settings and the independent 10 loaded fields', () => {
  const { document, loaded } = load(toms, tomsDoc(tomsGood))
  assert.deepEqual(document, tomsGood)
  assert.deepEqual(loaded, { onlyTrims: true, invRange: 289, invConnectorMax: 123456,
    wirelessRange: 7, advWirelessRange: 503, wirelessTermBeaconLvl: -1, wirelessTermBeaconLvlDim: 0,
    invLinkBeaconLvl: 1, invLinkBeaconLvlDim: 4, invDupScanSize: 532 })
  for (const v of [document, loaded]) assert.ok(Object.isFrozen(v))
  assert.throws(() => { loaded.invRange = 1 }, TypeError)
  assert.equal(load(toms, tomsDoc({ ...tomsGood, inventoryConnectorRange: 256 })).loaded.invRange, 65536)
})
test('Tom’s enforces all native inclusive bounds, complete atomic shape and int/bool distinction', () => {
  for (const [key, min, max] of [
    ['inventoryConnectorRange', 4, 256], ['invCableConnectorMaxScanSize', 16, 2147483647],
    ['wirelessReach', 4, 64], ['advWirelessRange', 16, 512], ['wirelessTermBeaconLvl', -1, 4],
    ['wirelessTermBeaconLvlDim', -1, 4], ['invLinkBeaconLvl', -1, 4], ['invLinkBeaconLvlDim', -1, 4],
    ['invDupScanSize', 0, 2147483647]
  ]) {
    for (const val of [min, max]) assert.equal(load(toms, tomsDoc({ ...tomsGood, [key]: val })).document[key], val)
    for (const val of [min - 1, max + 1, min + '.0',false]) assert.throws(() => load(toms, tomsDoc({ ...tomsGood, [key]: val })), invalid)
  }
  const { onlyTrimsConnect, ...missing } = tomsGood
  for (const bad of [tomsDoc(missing), tomsDoc({ ...tomsGood, onlyTrimsConnect: 1 }),
    tomsDoc({ ...tomsGood, invRange: 289 }), tomsDoc(tomsGood) + '\nonlyTrimsConnect=false', '[SERVER]\n' + tomsDoc(tomsGood)]) {
    assert.throws(() => load(toms, bad), invalid)
  }
  assert.equal(load(toms, tomsDoc({ ...tomsGood, onlyTrimsConnect: false })).loaded.onlyTrims, false)
})

const lrtDoc = (dur, ticks, fraction, max) => '["flash shield"]\nflash_shield_max_durability=' + dur +
  '\nflash_shield_cooldown=' + ticks + '\n[throwable]\nflash_shield_cooldown=' + fraction +
  '\n[melee]\nmelee_max_target=' + max
test('LRT preserves both identically named fields with different exact types and section scope', () => {
  for (const [dur, ticks, fraction, max] of [['1', '20', '0.01', '1'], ['32767', '32767', '2.0', '512'],
    ['450', '200', '0.5', '32'], ['4_000', '+25', '1e0', '2']]) {
    const value = load(lrt, lrtDoc(dur, ticks, fraction, max))
    assert.deepEqual(value, { 'flash shield': { flash_shield_max_durability: Number(dur.replace('_', '')),
      flash_shield_cooldown: Number(ticks) }, throwable: { flash_shield_cooldown: Number(fraction) },
    melee: { melee_max_target: Number(max) } })
    for (const section of Object.values(value)) assert.ok(Object.isFrozen(section))
    assert.ok(Object.isFrozen(value))
  }
  assert.deepEqual(load(lrt, '[melee]\nmelee_max_target=1\n[throwable]\nflash_shield_cooldown=1E0\n' +
    '["flash shield"]\nflash_shield_cooldown=20\nflash_shield_max_durability=1'), load(lrt, lrtDoc(1, 20, '1.0', 1)))
})
test('LRT rejects table, spelling, range and type confusion before returning state', () => {
  const valid = lrtDoc('1', '20', '0.5', '1')
  for (const [pos, bads] of [
    [0, ['0', '32768', '1.0']], [1, ['19', '32768', '20.0']],
    [2, ['0.009', '2.01', '1', 'true', 'inf', '"0.5"']], [3, ['0', '513', '1.0']]
  ]) for (const bad of bads) {
    const args = ['1', '20', '0.5', '1']; args[pos] = bad; assert.throws(() => load(lrt, lrtDoc(...args)), invalid)
  }
  for (const bad of [valid.replace('["flash shield"]', '[flash_shield]'), valid.replace('[throwable]', '[melee]'),
    valid.replace('[throwable]\n', ''), valid.replace('cooldown=0.5', 'max_durability=20'),
    valid.replace('melee_max_target=1', ''), valid + '\n[throwable]\nflash_shield_cooldown=1e0',
    valid + '\n__proto__=1', 'flash_shield_cooldown=200\n' + valid]) assert.throws(() => load(lrt, bad), invalid)
})

const corpseRoot = 'death_storage_duration=-1'
const corpseSection = '[corpse]\nskeleton_time=15\nlie_on_face=false\nshow_equipment=true\nfall_into_void=true\nlava_damage=false'
const accessSection = '[corpse.access]\nonly_owner=true\nskeleton=false'
const despawnSection = '[corpse.despawn]\ntime=31\nforce_time=-1'
const corpseDoc = [corpseRoot, corpseSection, accessSection, despawnSection].join('\n')
test('Corpse retains one root scalar, five parent and four nested values by path, fully immutable', () => {
  const expected = { death_storage_duration: -1, corpse: { skeleton_time: 15, lie_on_face: false,
    show_equipment: true, fall_into_void: true, lava_damage: false, access: { only_owner: true, skeleton: false },
    despawn: { time: 31, force_time: -1 } } }
  const result = load(corpse, corpseDoc)
  assert.deepEqual(result, expected)
  for (const obj of [result, result.corpse, result.corpse.access, result.corpse.despawn]) assert.ok(Object.isFrozen(obj))
  assert.deepEqual(load(corpse, [corpseRoot, corpseSection, despawnSection, accessSection].join('\r\n')), expected)
})
test('Corpse enforces inclusive integer ranges and all six BooleanValue types independently', () => {
  for (const [key, old, min, max] of [
    ['death_storage_duration', -1, -1, 2147483647], ['skeleton_time', 15, 0, 2147483647],
    ['time', 31, 20, 2147483647], ['force_time', -1, -1, 2147483647]
  ]) {
    for (const n of [min, max]) {
      const doc = load(corpse, corpseDoc.replace(key + '=' + old, key + '=' + n))
      assert.equal((doc[key] ?? doc.corpse[key] ?? doc.corpse.despawn[key]), n)
    }
    for (const token of [min - 1, max + 1, old + '.0', 'false', '"0"']) {
      assert.throws(() => load(corpse, corpseDoc.replace(key + '=' + old, key + '=' + token)), invalid)
    }
  }
  for (const k of ['lie_on_face', 'show_equipment', 'fall_into_void', 'lava_damage', 'only_owner', 'skeleton']) {
    const field = new RegExp('^' + k + '=(true|false)$', 'm')
    for (const tok of ['0', '"false"', 'False']) assert.throws(() => load(corpse, corpseDoc.replace(field, k + '=' + tok)), invalid)
    assert.throws(() => load(corpse, corpseDoc.replace(field, '')), invalid)
  }
})
test('Corpse does not merge or ignore unknown, duplicate, missing or mis-scoped tables and fields', () => {
  for (const doc of [
    corpseDoc.replace(corpseRoot, ''), corpseDoc + '\n' + corpseRoot, corpseDoc.replace('only_owner', 'access.only_owner'),
    corpseDoc.replace('[corpse.access]', '[access]'), corpseDoc.replace('[corpse.despawn]', '[corpse.access]'),
    corpseDoc.replace(corpseSection + '\n', ''), corpseDoc + '\n[corpse.despawn]', corpseDoc + '\nextra=false',
    corpseDoc.replace(accessSection, '[corpse.access]\nskeleton=false'), corpseDoc + '\nforce_time=12',
    corpseDoc.replace('only_owner=true', 'time=31'), corpseDoc.replace('[corpse.access]', '[[corpse.access]]'),
    corpseDoc.replace(corpseRoot, '[corpse]\n' + corpseRoot)
  ]) assert.throws(() => load(corpse, doc), invalid)
})

test('Inventory Sorter config is an immutable typed snapshot, not a live gameplay blacklist', () => {
  const bytes = '[blacklists]\ncontainerBlacklist=["ExampleMenu","ExampleMenu"]\nslotBlacklist=["example:slot","ë"]'
  const a = load(inventorySorter, bytes)
  const b = load(inventorySorter, bytes)
  assert.deepEqual(a, { containerBlacklist: ['ExampleMenu', 'ExampleMenu'], slotBlacklist: ['example:slot', 'ë'] })
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a.containerBlacklist) && Object.isFrozen(a.slotBlacklist))
  assert.notEqual(a, b)
  assert.throws(() => load(inventorySorter, bytes + '\nother=true'), /Invalid or unsupported PW2 Inventory Sorter/)
})
