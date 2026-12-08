'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { Reader, integer, list, str } = require('./codecs')
const { readSnapshot } = require('./fml3')
const { PW2_AUGMENT_NAMES, verifyPw2NativeAugments } = require('./pw2-backpacked-augment')
const { PW2_TF_ENFORCEMENT_NAMES } = require('./pw2-tf-enforcement')
const { verifyPw2NativeAeKeys } = require('./pw2-ae-key-types')
const { installPw2LiveAugmentTypes, installPw2LiveEnforcementTypes, installPw2LiveAeKeyTypes } =
  require('./pw2-live-small-registries')
const nameSets = require('../evidence/fixtures/pw2-small-registry-name-sets.json')
const refs = {
  'backpacked:augment_types': require('../evidence/pw2-backpacked-augment-native-recheck.json').tablesAndRegistryFrames,
  'twilightforest:enforcement': require('../evidence/pw2-enforcement-menu-native-recheck.json').proofs[0].witnesses,
  'ae2:keytypes': require('../evidence/pw2-ae-fluid-native-recheck.json').proofs[0].witnesses
}
const cases = [
  ['backpacked:augment_types', installPw2LiveAugmentTypes, PW2_AUGMENT_NAMES, 0x7fffffff],
  ['twilightforest:enforcement', installPw2LiveEnforcementTypes, PW2_TF_ENFORCEMENT_NAMES, 0x7fffffff],
  ['ae2:keytypes', installPw2LiveAeKeyTypes, ['ae2:f', 'ae2:i'], 0x7f]
]
const snapshot = rows => ({ entries: new Map(rows), aliases: new Map(), overrides: new Map(), blocked: [] })
const digest = data => createHash('sha256').update(data).digest('hex')

for (const [registry, install, names, cap] of cases) {
  const first = names.map((name, id) => [name, id])
  const second = names.map((name, i) => [name, cap - i]).reverse()
  test(registry + ' publishes the current exact identity set irrespective of ID/order; no replay authority', () => {
    const original = install(snapshot(first))
    const fresh = snapshot(second)
    const current = install(fresh)
    fresh.entries.clear()
    assert.equal(current.registry, registry)
    assert.equal(current.count, names.length)
    assert.ok(Object.isFrozen(current))
    for (const [name, id] of second) {
      const row = current.getByName(name)
      assert.ok(Object.isFrozen(row))
      assert.deepEqual(row, { name, id })
      assert.equal(row, current.getById(id))
      assert.notEqual(original.getByName(name).id, id)
      assert.equal(original.getById(id), undefined)
    }
    assert.equal(current.getById(0), undefined)
    assert.equal(current.getByName('constructor'), undefined)
    assert.equal(current.getRestriction, undefined)
    if (install === installPw2LiveAugmentTypes) {
      assert.throws(() => verifyPw2NativeAugments(null, null, current), /Expected installed PW2 augment view/)
    } else if (install === installPw2LiveAeKeyTypes) {
      assert.throws(() => verifyPw2NativeAeKeys(null, null, current), /Expected bound PW2 AE2/)
    }
  })

  test(registry + ' rejects missing entries, substituted identities, remaps and invalid IDs', () => {
    const valid = snapshot(first)
    for (const wrong of [null, snapshot(first.slice(1)), { ...valid, blocked: [0] },
      { ...valid, aliases: new Map([['test:alias', names[0]]]) },
      { ...valid, overrides: new Map([[names[0], 'test']]) }]) {
      assert.throws(() => install(wrong), /snapshot or remappings/)
    }
    assert.throws(() => install(snapshot([['test:replacement', 0], ...first.slice(1)].reverse())), /name set/)
    for (const id of [-1, cap + 1, 0.5, 1, '0', NaN]) {
      assert.throws(() => install(snapshot([[names[0], id], ...first.slice(1)])), /duplicate\/invalid numeric ID/)
    }
    const other = cases.find(([different]) => different !== registry)[1]
    assert.throws(() => other(valid), /snapshot or remappings/)
  })
}

const levelPath = process.env.OMNI_PW2_SMALL_REGISTRY_LEVEL_DAT
test('stock persisted registry rows independently reproduce all three audited original Forge frames',
  { skip: !levelPath }, async () => {
    const { parse, simplify } = require('prismarine-nbt')
    const stat = statSync(levelPath)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= 2 * 1024 * 1024)
    const bytes = readFileSync(levelPath)
    assert.equal(stat.size, bytes.length)
    const { fml } = simplify((await parse(bytes)).parsed)
    for (const [registry, install] of cases) {
      const proof = nameSets[registry]
      const row = fml.Registries[registry]
      assert.deepEqual([row.overrides, row.aliases, row.blocked], [[], [], []])
      assert.equal(row.ids.length, proof.count)
      const texts = row.ids.map(({ K, V }) => registry + '\t' + V + '\t' + K)
      assert.equal(digest(texts.sort().join('\n') + '\n'), proof.nativeRowsSha256)
      assert.equal(digest(row.ids.map(({ K }) => K).sort().join('\n') + '\n'), proof.namesSha256)
      const frame = Buffer.concat([integer(3), str(registry), Buffer.of(1),
        list(row.ids, ({ K, V }) => Buffer.concat([str(K), integer(V)])), Buffer.alloc(3)])
      const original = refs[registry].find(r => r.file === 'forge-registry-' + proof.nativeOrdinal + '.bin')
      assert.equal(frame.length, original.bytes)
      assert.equal(digest(frame), original.sha256)
      assert.equal(original.sha256, proof.nativeFrameSha256)
      const reader = new Reader(frame)
      assert.deepEqual([reader.count(), reader.resource(), reader.bool()], [3, registry, true])
      const view = install(readSnapshot(reader))
      for (const { K, V } of row.ids) assert.deepEqual(view.getById(V), { name: K, id: V })
    }
  })
