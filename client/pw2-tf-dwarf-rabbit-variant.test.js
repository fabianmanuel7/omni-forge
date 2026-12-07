'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer, str } = require('./codecs')
const {
  PW2_TF_DWARF_RABBIT_VARIANT_REGISTRY: REGISTRY,
  PW2_TF_DWARF_RABBIT_VARIANT_MAX_MANIFEST: MAX_MANIFEST,
  PW2_TF_DWARF_RABBIT_VARIANT_MAX_BODY: MAX_BODY,
  PW2_TF_DWARF_RABBIT_VARIANT_FILES: FILES,
  PW2_TF_DWARF_RABBIT_VARIANT_NAMES: NAMES,
  makePw2TfDwarfRabbitVariantInstaller: installer
} = require('./pw2-tf-dwarf-rabbit-variant')

const colors = ['brown', 'dutch', 'white']
const texture = i => 'twilightforest:textures/model/bunny' + colors[i] + '.png'
const digest = body => createHash('sha256').update(body).digest('hex')
const rawIds = () => new Map(NAMES.map((name, i) => [name, 203 - i * 47]))
const snapshot = (entries = rawIds()) => ({ entries, aliases: new Map(), overrides: new Map(), blocked: [] })
const sample = (name, accessor = 28, serializer = 4) => Buffer.concat([Buffer.of(accessor), integer(serializer), str(name)])

function specimens (ids = rawIds(), change) {
  const bodies = {}
  const rows = NAMES.map((name, i) => {
    let body = sample(name)
    const fields = [name, ids.get(name), texture(i), 28, 4, FILES[i]]
    if (change) body = change(fields, body, i) ?? body
    fields.push(body.length, digest(body))
    bodies[FILES[i]] = body
    return fields.join('\t')
  })
  const manifest = Buffer.from('name\tid\ttexture\taccessorId\tserializerId\tfile\tbytes\tsha256\n' + rows.join('\n') + '\n')
  return [manifest, bodies]
}

test('three DwarfRabbit variants bind immutable detached DataValues and dynamic Forge IDs', () => {
  const inputs = specimens()
  const install = installer(...inputs)
  const raw = snapshot()
  const view = install(raw)
  assert.equal(view.registry, REGISTRY)
  assert.equal(view.count, 3)
  assert.ok(Object.isFrozen(view) && Object.isFrozen(view.metadata) && Object.isFrozen(view.observations))
  assert.deepEqual(view.metadata, { accessorId: 28, serializerId: 4 })
  for (const [i, name] of NAMES.entries()) {
    const id = rawIds().get(name)
    const variant = view.getByName(name)
    assert.ok(Object.isFrozen(variant) && Object.isFrozen(view.observations[i]))
    assert.deepEqual(variant, { id, name, texture: texture(i) })
    assert.equal(view.getById(id), variant)
    assert.deepEqual(view.observations[i], { file: FILES[i], variant, byteLength: inputs[1][FILES[i]].length,
      sha256: digest(inputs[1][FILES[i]]) })
  }
  assert.equal(view.getByName('fixture:unknown'), undefined)
  assert.equal(view.getById('203'), undefined)
  inputs[0].fill(0)
  inputs[1][FILES[0]].fill(0)
  raw.entries.clear()
  assert.equal(view.getById(203).name, NAMES[0])
  const moved = new Map(NAMES.map((name, i) => [name, i * 131]))
  assert.equal(installer(...specimens(moved))(snapshot(moved)).getById(0).name, NAMES[0])
})

test('DwarfRabbit rejects malformed native identities, missing and stale tables, and all remaps', () => {
  const [manifest, bodies] = specimens()
  for (const invalid of [
    manifest.subarray(0, -1), Buffer.alloc(MAX_MANIFEST + 1),
    Buffer.from(manifest.toString().replace(NAMES[0], 'twilightforest:unknown'))
  ]) assert.throws(() => installer(invalid, bodies), /Twilight dwarf rabbit/)
  for (const [index, value] of [[1, '0203'], [1, 156], [1, '203\r'], [1, 0x80000000],
    [2, texture(1)], [3, 255], [4, -1], [5, FILES[1]]]) {
    assert.throws(() => installer(...specimens(rawIds(), (row, body, i) => { if (i === 0) row[index] = value })),
      /Twilight dwarf rabbit/)
  }
  assert.throws(() => installer(...specimens(rawIds(), (row, body, i) => {
    row[4] = 5
    return sample(NAMES[i], 28, 5)
  })), /original String serializer/)
  const absent = { ...bodies }; delete absent[FILES[0]]
  assert.throws(() => installer(manifest, absent), /all three/)
  assert.throws(() => installer(manifest, { ...bodies, extra: Buffer.of(1) }), /all three/)
  const accessor = { ...bodies }
  Object.defineProperty(accessor, FILES[0], { get: () => bodies[FILES[0]] })
  assert.throws(() => installer(manifest, accessor), /DataValue size/)
  assert.throws(() => installer(manifest, { ...bodies, [FILES[0]]: Buffer.alloc(bodies[FILES[0]].length) }), /digest/)

  const install = installer(manifest, bodies)
  const stale = snapshot(); stale.entries.set(NAMES[0], 777)
  assert.throws(() => install(stale), /original Forge authority/)
  stale.entries.delete(NAMES[0])
  assert.throws(() => install(stale), /full snapshot/)
  stale.entries.set('twilightforest:other', 203)
  assert.throws(() => install(stale), /original Forge authority/)
  for (const remaps of [
    { aliases: new Map([['twilightforest:other', NAMES[0]]]) },
    { overrides: new Map([[NAMES[0], 'twilightforest:other']]) }, { blocked: [0] }, { blocked: null }
  ]) assert.throws(() => install({ ...snapshot(), ...remaps }), /without remaps/)
})

test('DwarfRabbit digest rebinding does not admit wrong variants, metadata list terminators or noncanonical fields', () => {
  const attack = mutation => installer(...specimens(rawIds(), (fields, body, i) => i === 0 ? mutation(fields, body) : body))
  assert.throws(() => attack(() => sample(NAMES[1])), /variant differs/)
  assert.throws(() => attack(() => sample(NAMES[0], 20)), /accessor/)
  assert.throws(() => attack(() => sample(NAMES[0], 28, 5)), /serializer/)
  assert.throws(() => attack((row) => { row[3] = 20; return sample(NAMES[0], 20) }), /inconsistent/)
  assert.throws(() => attack((row, body) => Buffer.concat([body, Buffer.of(255)])), /trailing/)
  assert.throws(() => attack((row, body) => body.subarray(0, -1)), /end of packet/)
  assert.throws(() => attack((row, body) => Buffer.concat([Buffer.of(28, 132, 0), body.subarray(2)])), /VarInt/)
  assert.throws(() => attack(() => Buffer.alloc(MAX_BODY + 1)), /body length/)
})

const dir = process.env.OMNI_PW2_TF_DWARF_RABBIT_VARIANT_DIR
test('same boot stock Twilight Forge snapshot and three original DataValues agree', { skip: !dir }, () => {
  const { readSnapshot } = require('./fml3')
  const bounded = (name, max) => {
    const path = join(dir, name)
    const stat = statSync(path)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
    const value = readFileSync(path)
    assert.equal(value.length, stat.size)
    return value
  }
  const r = new Reader(bounded('forge-registry-26.bin', 1024))
  assert.equal(r.count(3), 3)
  assert.equal(r.resource(), REGISTRY)
  assert.equal(r.bool(), true)
  const view = installer(bounded('tf-dwarf-rabbit-variants.tsv', MAX_MANIFEST),
    Object.fromEntries(FILES.map(file => [file, bounded(file, MAX_BODY)])))(readSnapshot(r))
  assert.equal(view.count, 3)
  assert.deepEqual(view.observations.map(x => x.variant.name), NAMES)
  assert.deepEqual(view.observations.map(x => x.variant.texture), colors.map((_, i) => texture(i)))
  assert.equal(view.getByName('fixture:unknown'), undefined)
})
