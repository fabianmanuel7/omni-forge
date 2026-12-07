'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { integer, Reader, str } = require('./codecs')
const {
  PW2_AUGMENT_REGISTRY, PW2_AUGMENT_NAMES: NAMES, PW2_AUGMENT_SPECIMENS: LABELS, PW2_AUGMENT_MAX_BODY: MAX,
  makePw2AugmentInstaller: installer, verifyPw2NativeAugments: verify
} = require('./pw2-backpacked-augment')

const SOURCE = process.env.OMNI_PW2_AUGMENT_DIR
const payloads = {
  'backpacked:funnelling': [0, 0],
  'backpacked:hopper_bridge': [1, 1, 0, 0],
  'backpacked:lightweaver': [0, 0, 0, 6, 1],
  'backpacked:lootbound': [1, 1],
  'backpacked:quiverlink': [0],
  'backpacked:recall': [0],
  'backpacked:seedflow': [0, 1, 0]
}
const projected = {
  'backpacked:funnelling': { filterCount: 0, mode: 0 },
  'backpacked:hopper_bridge': { insert: true, extract: true, filterMode: 0, filterCount: 0 },
  'backpacked:lightweaver': { minimumLight: 6, sound: true },
  'backpacked:lootbound': { blocks: true, mobs: true },
  'backpacked:quiverlink': { priority: 0 },
  'backpacked:recall': { hasShelfKey: false },
  'backpacked:seedflow': { randomizeSeeds: false, useFilters: true, filterCount: 0 }
}
const ids = () => new Map(NAMES.map((name, i) => [name, 3000 - 80 * i]))
const snapshot = entries => ({ entries, aliases: new Map(), overrides: new Map(), blocked: [] })
const authority = entries => Buffer.from('name\tid\n' + NAMES.map(name => name + '\t' + entries.get(name)).join('\n') + '\n')
const stockBody = (i, payload) => Buffer.concat([integer(i % 4), str(NAMES[i]), Buffer.from(payload ?? payloads[NAMES[i]] ?? [])])
const samples = () => Object.fromEntries(LABELS.map((label, i) => [label, stockBody(i)]))
const manifest = bodies => Buffer.from('name\tposition\tbytes\tsha256\n' + NAMES.map((name, i) => {
  const b = bodies[LABELS[i]]
  return [name, i % 4, b.length, createHash('sha256').update(b).digest('hex')].join('\t')
}).join('\n') + '\n')
const stockView = () => installer(authority(ids()))(snapshot(ids()))

function assertViewAndDefaults (result, view) {
  assert.equal(result.length, 13)
  assert.ok(Object.isFrozen(result))
  for (const [index, r] of result.entries()) {
    assert.ok(Object.isFrozen(r) && Object.isFrozen(r.type) && Object.isFrozen(r.fields))
    assert.equal(r.position, index % 4)
    assert.equal(r.type.name, NAMES[index])
    assert.equal(view.getByName(r.type.name), r.type)
    assert.equal(view.getById(r.type.id), r.type)
    assert.deepEqual(r.fields, projected[r.type.name] ?? {})
  }
}

test('Backpacked stock type view requires exact full names and same-boot IDs without remaps', () => {
  const entries = ids()
  const table = authority(entries)
  const install = installer(table)
  table.fill(0)
  const actual = snapshot(entries)
  const view = install(actual)
  assert.ok(Object.isFrozen(view))
  assert.equal(view.registry, PW2_AUGMENT_REGISTRY)
  assert.equal(view.count, 13)
  assert.equal(view.getByName(NAMES[0]).id, 3000)
  assert.equal(view.getById(3000), view.getByName(NAMES[0]))
  assert.equal(view.getByName('unknown'), undefined)
  assert.equal(view.getById('3000'), undefined)
  actual.entries.clear()
  assert.equal(view.getByName(NAMES[0]).id, 3000, 'the view owns its identity table')
  assert.throws(() => install(actual), /complete/)
  const missing = ids(); missing.delete(NAMES[0])
  assert.throws(() => install(snapshot(missing)), /complete/)
  missing.set('backpacked:unobserved', 3000)
  assert.throws(() => install(snapshot(missing)), /differs/)
  const permuted = ids(); const v = permuted.get(NAMES[0])
  permuted.set(NAMES[0], permuted.get(NAMES[1])); permuted.set(NAMES[1], v)
  assert.throws(() => install(snapshot(permuted)), /differs/)
  for (const remap of [
    { aliases: new Map([['backpacked:old', NAMES[0]]]) },
    { overrides: new Map([[NAMES[0], 'other']]) },
    { blocked: [0] }
  ]) assert.throws(() => install({ ...snapshot(ids()), ...remap }), /no remaps/)

  const duplicate = ids(); duplicate.set(NAMES[0], duplicate.get(NAMES[1]))
  assert.throws(() => installer(authority(duplicate)), /Duplicate/)
  for (const change of ['-1', '01', '2147483648', '1e3', '1\r', 'NaN']) {
    assert.throws(() => installer(Buffer.from(authority(ids()).toString().replace('\t3000\n', '\t' + change + '\n'))), /Invalid/)
  }
  const reordered = authority(ids()).toString().split('\n')
  ;[reordered[1], reordered[2]] = [reordered[2], reordered[1]]
  assert.throws(() => installer(Buffer.from(reordered.join('\n'))), /out-of-order/)
})

test('Backpacked detached specimen parser projects only bounded original default fields', () => {
  const evidence = samples()
  const currentView = stockView()
  const result = verify(manifest(evidence), evidence, currentView)
  assertViewAndDefaults(result, currentView)
  assert.throws(() => verify(manifest(evidence), evidence, { ...currentView }), /installed/)
  const alternateIds = new Map(NAMES.map((name, i) => [name, 8 + i * 3]))
  const other = installer(authority(alternateIds))(snapshot(alternateIds))
  const sameNamedBodies = verify(manifest(evidence), evidence, other)
  assert.equal(sameNamedBodies[0].type.id, 8, 'writer carries the name, not Forge numeric ID')
})

test('Backpacked replay defaults reject extra witnesses, malformed metadata and altered body semantics', () => {
  const view = stockView()
  const evidence = samples()
  const meta = manifest(evidence)
  const absent = { ...evidence }; delete absent[LABELS[0]]
  assert.throws(() => verify(meta, absent, view), /exactly 13/)
  assert.throws(() => verify(meta, { ...evidence, bogus: Buffer.from([0]) }, view), /exactly 13/)
  assert.throws(() => verify(Buffer.from(meta.toString().replace(/\t0\t/, '\t1\t')), evidence, view), /writer evidence/)
  const swapped = { ...evidence, [LABELS[0]]: evidence[LABELS[1]] }
  assert.throws(() => verify(meta, swapped, view), /writer evidence/)
  assert.throws(() => verify(manifest(swapped), swapped, view), /position or type/)

  const mutated = (i, b, pattern) => {
    const candidate = { ...evidence, [LABELS[i]]: b }
    assert.throws(() => verify(manifest(candidate), candidate, view), pattern)
  }
  mutated(0, Buffer.concat([Buffer.of(0x80, 0x00), evidence[LABELS[0]].subarray(1)]), /VarInt/)
  mutated(0, Buffer.concat([Buffer.of(0, 3 + NAMES[0].length, 0xef, 0xbb, 0xbf), Buffer.from(NAMES[0])]), /position or type/)
  mutated(0, Buffer.concat([evidence[LABELS[0]], Buffer.of(0)]), /trailing/)
  mutated(2, stockBody(2, [1, 0]), /VarInt/)
  mutated(2, stockBody(2, [0, 1]), /default/)
  mutated(4, stockBody(4, [2, 1, 0, 0]), /boolean/)
  mutated(4, stockBody(4, [1, 1, 1, 0]), /default/)
  mutated(7, stockBody(7, [0, 0, 0, 7, 1]), /default/)
  mutated(8, stockBody(8, [1, 0]), /default/)
  mutated(9, stockBody(9, [1]), /default/)
  mutated(10, stockBody(10, [1]), /default/)
  mutated(12, stockBody(12, [0, 1, 0, 0]), /trailing/)
  for (let i = 0; i < NAMES.length; i++) {
    for (let len = 1; len < evidence[LABELS[i]].length; len++) {
      mutated(i, evidence[LABELS[i]].subarray(0, len), /Unexpected end/)
    }
  }
})

test('same-boot Backpacked augment Forge snapshot and all 13 original writers', { skip: !SOURCE }, () => {
  const { readSnapshot } = require('./fml3')
  const boundedRead = (name, max) => {
    const path = join(SOURCE, name)
    const stat = statSync(path)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
    const bytes = readFileSync(path)
    assert.equal(bytes.length, stat.size)
    return bytes
  }
  const reader = new Reader(boundedRead('forge-registry-9.bin', 8192))
  assert.equal(reader.count(255), 3)
  assert.equal(reader.resource(), PW2_AUGMENT_REGISTRY)
  assert.equal(reader.bool(), true)
  const nativeSnapshot = readSnapshot(reader)
  reader.finish()
  const view = installer(boundedRead('augment-authority.tsv', 4096))(nativeSnapshot)
  const nativeBodies = Object.fromEntries(LABELS.map(label => [label, boundedRead(label + '.bin', MAX)]))
  const originals = verify(boundedRead('augment-samples.tsv', 4096), nativeBodies, view)
  assertViewAndDefaults(originals, view)
  for (const [i, label] of LABELS.entries()) {
    assert.deepEqual(nativeBodies[label], stockBody(i), label + ' matches every independently identified field byte')
  }
})
