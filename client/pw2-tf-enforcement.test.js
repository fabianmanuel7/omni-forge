'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader } = require('./codecs')
const {
  PW2_TF_ENFORCEMENT_REGISTRY: REGISTRY,
  PW2_TF_ENFORCEMENT_NAMES: NAMES,
  PW2_TF_ENFORCEMENT_RESTRICTIONS: RESTRICTIONS,
  PW2_TF_ENFORCEMENT_MAX_AUTHORITY: AUTHORITY_MAX,
  PW2_TF_ENFORCEMENT_MAX_REFERENCES: REFERENCES_MAX,
  PW2_TF_ENFORCEMENT_MAX_NBT: NBT_MAX,
  makePw2TfEnforcementInstaller: installer
} = require('./pw2-tf-enforcement')

const SOURCE = process.env.OMNI_PW2_TF_ENFORCEMENT_DIR
const { proto } = require('prismarine-nbt')
const types = ['darkness', 'darkness', 'acid_rain', 'fire', 'frost', 'acid_rain', 'frost', 'hunger', 'acid_rain']
  .map(n => 'twilightforest:' + n)
const fixtureIds = () => new Map(NAMES.map((name, i) => [name, 801 - i * 27]))
const restrictionIds = RESTRICTIONS.map((_, i) => 211 + i * 5)
const snapshot = (entries = fixtureIds()) => ({ entries, aliases: new Map(), overrides: new Map(), blocked: [] })
const authority = (ids = fixtureIds()) => Buffer.from('name\tid\n' + NAMES.map(name => name + '\t' + ids.get(name)).join('\n') + '\n')
const refs = (names = types, ids = restrictionIds) => Buffer.from('restriction\tregistryId\tenforcement\n' +
  RESTRICTIONS.map((name, i) => [name, ids[i], names[i]].join('\t')).join('\n') + '\n')

const tag = (type, value) => ({ type, value })
const compound = value => tag('compound', value)
const str = value => tag('string', value)
const int = value => tag('int', value)
const list = (type, value) => tag('list', { type, value })
const row = (id, name, element) => ({ id: int(id), name: str(name), element: compound(element) })
const registry = (name, records) => compound({ type: str(name), value: list('compound', records) })
const painting = () => ({
  width: int(32), height: int(32),
  layers: list('compound', [{ path: str('gems'), fullbright: tag('byte', 0) }])
})
const root = (names = types, ids = restrictionIds) => ({
  ...compound({
    'twilight:magic_paintings': registry('twilight:magic_paintings', [
      row(1, 'twilightforest:darkness', painting()),
      row(6, 'twilightforest:lucid_lands', painting())
    ]),
    'twilight:restrictions': registry('twilight:restrictions', RESTRICTIONS.map((name, i) => row(ids[i], name, {
      enforcement: str(names[i]), multiplier: tag('float', 1), advancements: list('string', ['twilightforest:progress_lich'])
    })))
  }),
  name: ''
})
const encode = nbt => proto.createPacketBuffer('nbt', nbt)
const witness = () => [authority(), refs(), encode(root())]

test('detached Twilight enforcement owns an immutable same-boot ID and Restriction.CODEC view', () => {
  const inputs = witness()
  const install = installer(...inputs)
  for (const b of inputs) b.fill(0)
  const current = snapshot()
  const view = install(current)
  assert.equal(view.registry, REGISTRY)
  assert.equal(view.count, 5)
  assert.equal(view.restrictionCount, 9)
  assert.ok(Object.isFrozen(view))
  assert.equal(view.getById(801), view.getByName(NAMES[0]))
  assert.equal(view.getById('801'), undefined)
  assert.equal(view.getByName('twilightforest:unknown'), undefined)
  assert.equal(view.getRestriction('twilightforest:unknown'), undefined)
  for (const [i, name] of RESTRICTIONS.entries()) {
    const record = view.getRestriction(name)
    const type = view.getByName(types[i])
    assert.ok(Object.isFrozen(record) && Object.isFrozen(type))
    assert.equal(record.enforcement, types[i])
    assert.equal(record.name, name)
    assert.equal(record.id, restrictionIds[i], 'restriction wire IDs are independent of Forge enforcement IDs')
    assert.equal(type, record.type)
    assert.equal(view.getById(type.id), type)
  }
  current.entries.clear()
  assert.equal(view.getById(801).name, NAMES[0])
  assert.throws(() => install(current), /full snapshot/)
  const shiftedIds = new Map(NAMES.map((name, i) => [name, i * 97]))
  assert.equal(installer(authority(shiftedIds), refs(), encode(root()))(snapshot(shiftedIds)).getById(0).name, NAMES[0])
})

test('Twilight rejects missing, aliased, blocked, stale and malformed registry authority', () => {
  const install = installer(...witness())
  const absent = fixtureIds(); absent.delete(NAMES[0])
  assert.throws(() => install(snapshot(absent)), /full snapshot/)
  absent.set('twilightforest:unexpected', 801)
  assert.throws(() => install(snapshot(absent)), /differs/)
  const swap = fixtureIds()
  swap.set(NAMES[0], fixtureIds().get(NAMES[1])); swap.set(NAMES[1], 801)
  assert.throws(() => install(snapshot(swap)), /differs/)
  for (const injected of [
    { aliases: new Map([['twilightforest:stale', NAMES[0]]]) },
    { overrides: new Map([[NAMES[0], 'forged']]) },
    { blocked: [0] }, { blocked: null }
  ]) assert.throws(() => install({ ...snapshot(), ...injected }), /no remaps/)

  const dup = fixtureIds(); dup.set(NAMES[0], dup.get(NAMES[1]))
  assert.throws(() => installer(authority(dup), refs(), encode(root())), /duplicate enforcement/)
  for (const invalid of ['01', '-1', '2147483648', 'NaN', '1e0', '1\r']) {
    const bogus = Buffer.from(authority().toString().replace('\t801\n', '\t' + invalid + '\n'))
    assert.throws(() => installer(bogus, refs(), encode(root())), /enforcement ID/)
  }
  const unsorted = authority().toString().split('\n')
  ;[unsorted[1], unsorted[2]] = [unsorted[2], unsorted[1]]
  assert.throws(() => installer(Buffer.from(unsorted.join('\n')), refs(), encode(root())), /row name or order/)
})

test('Twilight requires original named restriction rows and rejects changed/swapped keys and NBT framing', () => {
  const [a, r, b] = witness()
  assert.throws(() => installer(a, r.subarray(0, -1), b), /restrictions table/)
  assert.throws(() => installer(a, refs(types, restrictionIds.map(id => id + 1)), b), /restriction mismatch/)
  assert.throws(() => installer(a, r, encode(root(types, restrictionIds.map(id => id + 1)))), /restriction mismatch/)
  const swapped = [...types]; [swapped[2], swapped[3]] = [swapped[3], swapped[2]]
  assert.throws(() => installer(a, refs(swapped), encode(root(swapped))), /restriction mismatch/)
  const unknown = [...types]; unknown[4] = 'twilightforest:unobserved'
  assert.throws(() => installer(a, r, encode(root(unknown))), /restriction enforcement/)

  const extra = root()
  extra.value['twilight:unexpected'] = compound({})
  assert.throws(() => installer(a, r, encode(extra)), /twilight roots/)
  const bogusCompanion = root()
  bogusCompanion.value['twilight:magic_paintings'] = compound({})
  assert.throws(() => installer(a, r, encode(bogusCompanion)), /Unsupported PW2 Twilight registry/)
  const named = root(); named.name = 'nonempty'
  assert.throws(() => installer(a, r, encode(named)), /unnamed root/)
  assert.throws(() => installer(a, r, Buffer.alloc(NBT_MAX + 1)), /NBT size/)
  assert.throws(() => installer(a, r, Buffer.concat([b, Buffer.of(0)])), /trailing/)
  for (const len of [0, 3, 20, b.length - 1]) {
    assert.throws(() => installer(a, r, b.subarray(0, len)), /NBT size|Unexpected end/)
  }
  // Duplicate the complete set of keys in the top-level compound without
  // making the framing invalid: a generic map decoder alone loses duplicates.
  const duplicateKeys = Buffer.concat([b.subarray(0, -1), b.subarray(3)])
  assert.throws(() => installer(a, r, duplicateKeys), /NBT round-trip/)
})

test('original same-boot Twilight enforcement Forge snapshot and Restriction.CODEC NBT', { skip: !SOURCE }, () => {
  const { readSnapshot } = require('./fml3')
  function bounded (name, max) {
    const path = join(SOURCE, name)
    const status = statSync(path)
    assert.ok(status.isFile() && status.size > 0 && status.size <= max, name)
    const value = readFileSync(path)
    assert.equal(value.length, status.size)
    return value
  }
  const reader = new Reader(bounded('forge-registry-11.bin', 8192))
  assert.equal(reader.count(255), 3)
  assert.equal(reader.resource(), REGISTRY)
  assert.equal(reader.bool(), true)
  const snap = readSnapshot(reader)
  reader.finish()
  const view = installer(bounded('tf-enforcement-authority.tsv', AUTHORITY_MAX),
    bounded('tf-enforcement-restrictions.tsv', REFERENCES_MAX),
    bounded('twilight-registries.nbt', NBT_MAX))(snap)
  assert.equal(view.restrictionCount, 9)
  assert.equal(view.count, 5)
  for (const [name, id] of snap.entries) assert.equal(view.getById(id), view.getByName(name))
  const lookedUp = RESTRICTIONS.map(name => view.getRestriction(name).type.name)
  assert.deepEqual(lookedUp, types)
  assert.deepEqual([...new Set(lookedUp)].sort(), [...NAMES])
})
