'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const {
  PW2_AETHER_ADVANCEMENT_SOUND_REGISTRY: REGISTRY,
  PW2_AETHER_ADVANCEMENT_SOUND_NAMES: NAMES,
  PW2_AETHER_ADVANCEMENT_SOUND_CASES: CASES,
  PW2_AETHER_ADVANCEMENT_SOUND_MAX_AUTHORITY: MAX_AUTHORITY,
  PW2_AETHER_ADVANCEMENT_SOUND_MAX_CASES: MAX_CASES,
  makePw2AetherAdvancementSoundInstaller: installer
} = require('./pw2-aether-advancement-sound')

const stockRoot = 'aether:enter_aether'
const sentinel = 'minecraft:intentionally_empty'
const sounds = [
  'aether:ui.toast.aether_bronze', sentinel, 'aether:ui.toast.aether_general',
  'aether:ui.toast.aether_gold', 'aether:ui.toast.aether_silver'
]
const authorityIds = () => new Map(NAMES.map((name, i) => [name, 151 - i * 17]))
const snapshot = (entries = authorityIds()) => ({ entries, aliases: new Map(), overrides: new Map(), blocked: [] })
const authority = (ids = authorityIds()) => Buffer.from('override\tid\tpriority\tsound\n' + NAMES.map((name, i) =>
  [name, ids.get(name), i === 2 ? 0 : 10, sounds[i]].join('\t')).join('\n') + '\n')
const winners = [1, 2, 0, 4, 3, -1, 0, 1]
const rootChain = stockRoot + ',aether:the_aether'
const bronzeChain = 'aether:enchanted_gravitite,aether:craft_altar,aether:zanite,' + rootChain
const silverChain = 'aether:lance_loot,aether:bronze_dungeon,' + bronzeChain
const goldChain = 'aether:regen_stone,aether:silver_dungeon,' + silverChain
const caseParents = ['aether:the_aether', rootChain, bronzeChain, silverChain, goldChain, '-', '-', '-']
const cases = () => Buffer.from('advancement\tparents\twinner\tsound\n' + CASES.map((name, i) =>
  [name, caseParents[i], NAMES[winners[i]] ?? '-', sounds[winners[i]] ?? '-'].join('\t')).join('\n') + '\n')
const change = (b, from, to) => Buffer.from(b.toString('latin1').replace(from, to), 'latin1')

test('Aether override view keeps exact original objects, and distinguishes silence from no match', () => {
  const raw = snapshot()
  const authorityTsv = authority()
  const casesTsv = cases()
  const view = installer(authorityTsv, casesTsv)(raw)
  assert.equal(view.registry, REGISTRY)
  assert.equal(view.count, 5)
  assert.equal(view.caseCount, 8)
  assert.ok(Object.isFrozen(view))
  for (const [i, name] of NAMES.entries()) {
    const id = authorityIds().get(name)
    const row = view.getByName(name)
    assert.ok(Object.isFrozen(row))
    assert.equal(view.getById(id), row)
    assert.deepEqual(row, { name, id, sound: sounds[i], priority: i === 2 ? 0 : 10, intentionalSilence: i === 1 })
  }
  assert.equal(view.getById('151'), undefined)
  assert.equal(view.getByName('aether:unlisted'), undefined)
  assert.equal(view.getCase('aether:unlisted'), undefined)
  for (const [i, name] of CASES.entries()) {
    const c = view.getCase(name)
    assert.ok(Object.isFrozen(c) && Object.isFrozen(c.parents))
    assert.deepEqual(c, { advancement: name, parents: caseParents[i] === '-' ? [] : caseParents[i].split(','),
      selected: winners[i] < 0 ? null : view.getByName(NAMES[winners[i]]) })
    assert.equal(view.select(c.advancement, c.parents), c.selected)
  }
  assert.equal(view.getCase(stockRoot).selected.sound, sentinel)
  assert.equal(view.getCase('minecraft:story/root').selected, null)
  raw.entries.clear()
  authorityTsv.fill(0)
  casesTsv.fill(0)
  assert.equal(view.getById(151).sound, sounds[0])
  assert.equal(view.getCase(stockRoot).selected.sound, sentinel)
})

test('Aether selector uses exact namespace for ancestry but path only for the current high-priority override', () => {
  const view = installer(authority(), cases())(snapshot())
  const select = view.select
  assert.equal(select('fixture:enter_aether', []).sound, sentinel)
  assert.equal(select('fixture:bronze_dungeon', []).sound, sounds[0])
  assert.equal(select('minecraft:silver_dungeon', [stockRoot]).sound, sounds[4])
  assert.equal(select('fixture:other', ['fixture:enter_aether']), null)
  assert.equal(select('aether:other', ['aether:gold_dungeon', stockRoot]).sound, sounds[2])
  assert.equal(select('fixture:other', ['aether:gold_dungeon']), null)
  assert.equal(select('fixture:steps/gold_dungeon', []), null)
  for (const [name, parents] of [
    ['aether:foo\n', []], ['aether:foo\r', []], ['foo', []], ['aether:foo', [stockRoot + '\n']],
    ['aether:foo', [stockRoot, stockRoot]], ['aether:foo', ['aether:foo']],
    ['aether:foo', Array.from({ length: 65 }, (_, i) => 'aether:p' + i)],
    ['aether:foo', [stockRoot, , 'aether:root']], ['aether:foo', 'aether:root']
  ]) assert.throws(() => select(name, parents), /ancestry/)
})

test('Aether rejects incomplete, duplicate, noncanonical, stale, remapped and mislabelled evidence', () => {
  const rawAuthority = authority()
  const rawCases = cases()
  for (const invalid of ['001', '-1', '2147483648', 'NaN', '1e0', '151\r', '134']) {
    assert.throws(() => installer(change(rawAuthority, '\t151\t', '\t' + invalid + '\t'), rawCases), /override ID|priority or sound/)
  }
  for (const invalid of [rawAuthority.subarray(0, -1), Buffer.alloc(MAX_AUTHORITY + 1),
    change(rawAuthority, '\t10\t', '\t0\t'), change(rawAuthority, '\t0\t', '\t00\t'),
    change(rawAuthority, '\t' + sentinel, '\t-'),
    change(rawAuthority, 'aether:bronze_dungeon', 'aether:surprise')]) {
    assert.throws(() => installer(invalid, rawCases), /Aether advancement/)
  }
  for (const invalid of [
    rawCases.subarray(0, -1), Buffer.alloc(MAX_CASES + 1),
    change(rawCases, 'aether:zanite,' + stockRoot, 'aether:zanite,fixture:enter_aether'),
    change(rawCases, 'aether:zanite,' + stockRoot, stockRoot + ',' + stockRoot),
    change(rawCases, 'aether:zanite,' + stockRoot, 'aether:bronze_dungeon,' + stockRoot),
    change(rawCases, 'aether:blue_aercloud\t' + rootChain, 'aether:blue_aercloud\t' + stockRoot),
    change(rawCases, 'fixture:enter_aether\t-', 'fixture:enter_aether\t' + stockRoot),
    change(rawCases, 'aether:the_aether\taether:empty\t' + sentinel, 'aether:the_aether\t-\t-'),
    change(rawCases, 'minecraft:story/root\t-\t-\t-', 'minecraft:story/root\t-\taether:empty\t' + sentinel),
    change(rawCases, 'fixture:bronze_dungeon', 'fixture:other')
  ]) assert.throws(() => installer(rawAuthority, invalid), /Aether advancement/)

  const install = installer(rawAuthority, rawCases)
  const stale = snapshot()
  stale.entries.set(NAMES[0], 200)
  assert.throws(() => install(stale), /native authority/)
  stale.entries.delete(NAMES[0])
  assert.throws(() => install(stale), /full snapshot/)
  stale.entries.set('aether:unknown', 151)
  assert.throws(() => install(stale), /native authority/)
  for (const injected of [
    { aliases: new Map([['aether:legacy', NAMES[0]]]) },
    { overrides: new Map([[NAMES[0], 'aether:other']]) },
    { blocked: [0] }, { blocked: null }
  ]) assert.throws(() => install({ ...snapshot(), ...injected }), /without remaps/)

  const differentBoot = new Map(NAMES.map((name, i) => [name, i * 103]))
  assert.equal(installer(authority(differentBoot), rawCases)(snapshot(differentBoot)).getById(0).name, NAMES[0])
})

const dir = process.env.OMNI_PW2_AETHER_ADVANCEMENT_SOUND_DIR
test('same stock boot Aether Forge snapshot and detached original selector outputs agree', { skip: !dir }, () => {
  const { Reader } = require('./codecs')
  const { readSnapshot } = require('./fml3')
  const bounded = (name, max) => {
    const path = join(dir, name)
    const stat = statSync(path)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
    const value = readFileSync(path)
    assert.equal(value.length, stat.size)
    return value
  }
  const frame = new Reader(bounded('forge-registry-15.bin', 1024))
  assert.equal(frame.count(3), 3)
  assert.equal(frame.resource(), REGISTRY)
  assert.equal(frame.bool(), true)
  const view = installer(bounded('aether-advancement-sound-authority.tsv', MAX_AUTHORITY),
    bounded('aether-advancement-sound-cases.tsv', MAX_CASES))(readSnapshot(frame))
  assert.equal(view.count, 5)
  assert.equal(view.caseCount, 8)
  for (let i = 0; i < CASES.length; i++) {
    assert.equal(view.getCase(CASES[i]).selected?.sound ?? null, sounds[winners[i]] ?? null)
  }
})
