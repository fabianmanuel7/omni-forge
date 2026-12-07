'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { integer, list, str } = require('./codecs')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab, FLUID_TYPE } = require('./pw2-detached-replay-test-fixture')

const dir = process.env.OMNI_PW2_BLOCK_SERIALIZER_SESSION_DIR
const { lab, capture, frames, stockStart, orderedLab, readEvidence, readCatalogEvidence, readPtbpEvidence,
  frameSnapshot, progress, refused, absentSnapshot, swapFirstIds } = createPw2DetachedReplayLab(dir)

const stages = [
  { registry: 'minecraft:block', count: 14696, option: 'localBlockCatalogRegistryEvidence',
    getter: 'getLocalBlockCatalogRegistry', receipt: 'blockCatalog', keys: ['authority', 'stateMap', 'manifest', 'bodies'] },
  { registry: 'forge:entity_data_serializers', count: 22, option: 'localEntityDataSerializerRegistryEvidence',
    getter: 'getLocalEntityDataSerializerRegistry', receipt: 'entityDataSerializers', keys: ['authority', 'manifest', 'bodies'] }
]

function evidence (end) {
  const out = {}
  if (end >= 0) {
    const b = require('./pw2-block-catalog')
    out[stages[0].option] = {
      authority: capture('block-catalog-authority.tsv', b.PW2_BLOCK_CATALOG_AUTHORITY_MAX),
      stateMap: capture('block-catalog-state-map.tsv', b.PW2_BLOCK_CATALOG_STATE_MAP_MAX),
      manifest: capture('block-catalog-samples.tsv', b.PW2_BLOCK_CATALOG_SAMPLES_MAX),
      bodies: Object.fromEntries(b.PW2_BLOCK_CATALOG_SAMPLE_FILES.map(file => [file, capture(file, b.PW2_BLOCK_CATALOG_BODY_MAX)]))
    }
  }
  if (end >= 1) {
    const e = require('./pw2-entity-data-serializer')
    out[stages[1].option] = {
      authority: capture('pw2-entity-serializer-authority.tsv', e.PW2_ENTITY_DATA_SERIALIZER_MAX_AUTHORITY),
      manifest: capture('pw2-entity-serializer-samples.tsv', e.PW2_ENTITY_DATA_SERIALIZER_MAX_MANIFEST),
      bodies: capture('pw2-entity-serializer-data.bin', e.PW2_ENTITY_DATA_SERIALIZER_MAX_BODIES)
    }
  }
  return out
}
const prior = queue => ({ ...readEvidence(queue), ...readCatalogEvidence(2), ...readPtbpEvidence() })

test('block and entity data serializer evidence require an exclusive socket-free 1.20.1 client', () => {
  for (const { registry, option, getter, keys } of stages) {
    const shape = Object.fromEntries(keys.map(key => [key, Buffer.of(0)]))
    for (const properties of [{ socket: {} }, { setSocket () {} }, { version: '1.20.2' }]) {
      assert.throws(() => lab({ [option]: shape }, properties), /exclusive PW2 .* evidence on an in-memory client/)
    }
    for (const invalid of [null, {}, { ...shape, [Symbol('extra')]: true },
      { ...shape, get authority () { assert.fail('Should not invoke accessor') } }]) {
      assert.throws(() => lab({ [option]: invalid }), /exclusive PW2 .* evidence on an in-memory client/)
    }
    const policy = buildPolicy({ registries: { [registry]: 'other' } },
      { registries: { [registry]: { version: 'other', install () {} } } })
    assert.throws(() => lab({ policy, [option]: shape }), /exclusive PW2 .* evidence on an in-memory client/)
    assert.equal(lab({}).session[getter](), undefined)
  }
})

for (const [index, stage] of stages.entries()) {
  const ordinal = 22 + index
  test('same-boot replay through ' + ordinal + ': ' + stage.registry + ' is installed before its detached reply', { skip: !dir }, t => {
    const queue = frames()
    const frame = queue[ordinal - 1]
    const next = queue[ordinal]
    assert.equal(frame.name, stage.registry)
    assert.equal(next.name, stages[index + 1]?.registry ?? 'minecraft:mob_effect')
    const provided = evidence(index)
    const f = orderedLab({ ...prior(queue), ...provided })
    const baseline = stockStart(undefined)
    assert.deepEqual(f.sent.find(r => r.id === 2).body, baseline.sent.find(r => r.id === 2).body)
    for (const artifact of Object.values(provided)) {
      for (const value of Object.values(artifact)) {
        if (Buffer.isBuffer(value)) value.fill(0)
        else for (const body of Object.values(value)) body.fill(0)
      }
    }
    progress(f, queue.slice(0, ordinal - 1))
    assert.equal(f.session[stage.getter](), undefined)
    progress(f, [frame])
    const view = f.session[stage.getter]()
    assert.equal(f.sent.at(-1)[stage.receipt], view)
    assert.ok(Object.isFrozen(view))
    assert.equal(view.registry, stage.registry)
    assert.equal(view.count, stage.count)
    assert.equal(view.behaviorApplied, false)
    const snapshot = frameSnapshot(frame)
    assert.equal(snapshot.entries.size, stage.count)
    for (const [name, id] of snapshot.entries) {
      assert.equal(view.getByName(name)?.id, id)
      assert.equal(view.getById(id)?.name, name)
    }
    if (index === 0) {
      assert.equal(view.stateCount, 1073665)
      assert.equal(snapshot.aliases.size, 1)
      assert.equal(snapshot.aliases.get(view.alias.oldName), view.alias.canonicalName)
      assert.equal(view.resolveName(view.alias.oldName).id, view.alias.canonicalId)
      assert.equal(view.getByName(view.alias.oldName), undefined)
      for (const { stateId, type } of view.observations) {
        assert.notEqual(stateId, type.id)
        assert.deepEqual(view.getBlockByStateId(stateId), type)
      }
      const [, vaultFirst, vaultSecond] = view.observations
      assert.equal(vaultFirst.type.name, 'create:item_vault')
      assert.equal(vaultSecond.type.name, vaultFirst.type.name)
      assert.equal(vaultSecond.stateId, vaultFirst.stateId + 1)
    } else {
      const painting = view.observations.find(row => row.specimen === 'painting')
      assert.equal(painting.value, f.session.getLocalPaintingVariantRegistry().getByName('minecraft:kebab'))
      assert.deepEqual(view.observations.filter(row => row.scope === 'vanilla').map(row => row.wireId), [4, 24])
      assert.equal(view.observations.find(row => row.specimen === 'string').value, 'PW2 niño')
      assert.deepEqual(view.observations.find(row => row.specimen === 'vec3').value, { x: 1.25, y: -2.5, z: 3.75 })
      assert.equal(view.observations.filter(row => row.specimen.startsWith('direction-')).length, 7)
    }
    for (const later of stages.slice(index + 1)) assert.equal(f.session[later.getter](), undefined)
    assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
    refused(f, next, { code: 'UNSUPPORTED_REGISTRY', message: /No local registry decoder/ })
    t.diagnostic(ordinal + '/28 exact registries; no reply for ' + next.name + ' and no PLAY')
  })

  test(stage.registry + ' rejects stale or malformed detached proof, out-of-order frames, and late sockets', { skip: !dir }, () => {
    const queue = frames()
    const frame = queue[ordinal - 1]
    const originalPrior = prior(queue)
    const original = evidence(index)
    const proof = original[stage.option]
    const noModList = lab({ [stage.option]: proof })
    noModList.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([FLUID_TYPE], str), integer(0)]))
    assert.equal(noModList.sent.length, 0)
    assert.equal(noModList.failures[0]?.code, 'UNSUPPORTED_REGISTRY')
    assert.ok(noModList.failures[0]?.message.includes('does not advertise ' + stage.registry))
    for (const mode of ['absent', 'swapped', 'duplicate', 'truncated', 'trailing', 'out of order', 'late socket', 'late report', 'stale proof']) {
      let f
      const stale = index === 0
        ? { ...proof, stateMap: Buffer.from(proof.stateMap) }
        : { ...proof, bodies: Buffer.from(proof.bodies) }
      if (mode === 'stale proof') (stale.stateMap ?? stale.bodies)[0] ^= 1
      f = orderedLab({ ...originalPrior, ...original, [stage.option]: mode === 'stale proof' ? stale : proof,
        report (kind, details) {
          if (mode === 'late report' && kind === 'forge_registry' && details.name === stage.registry) f.client.socket = {}
        } })
      progress(f, queue.slice(0, ordinal - (mode === 'out of order' ? 2 : 1)))
      if (mode === 'late socket') f.client.socket = {}
      const body = mode === 'absent' ? absentSnapshot(frame.name)
        : mode === 'swapped' || mode === 'duplicate' ? swapFirstIds(frame.body, mode === 'duplicate')
          : mode === 'truncated' ? frame.body.subarray(0, -1)
            : mode === 'trailing' ? Buffer.concat([frame.body, Buffer.of(0)]) : frame.body
      refused(f, frame, { body })
      assert.equal(f.session[stage.getter](), undefined)
    }
  })
}

// Both fixtures must come from separate stock JVMs. Compare the measured
// ordering only after each session has independently verified its own proof.
const secondDir = process.env.OMNI_PW2_BLOCK_SERIALIZER_SECOND_DIR
test('two stock boots independently bind #22 and reject cross-boot block evidence when IDs differ', { skip: !dir || !secondDir }, t => {
  const { realpathSync } = require('node:fs')
  assert.notEqual(realpathSync(dir), realpathSync(secondDir))
  const { makePw2BlockCatalogWitness } = require('./pw2-block-catalog')
  function sample (folder) {
    const h = createPw2DetachedReplayLab(folder)
    const queue = h.frames()
    const options = h.readBlockSerializerEvidence(0)
    const proof = options[stages[0].option]
    const f = h.orderedLab({
      ...h.readEvidence(queue), ...h.readCatalogEvidence(2), ...h.readPtbpEvidence(), ...options
    })
    h.progress(f, queue.slice(0, 22))
    const view = f.session.getLocalBlockCatalogRegistry()
    const snapshot = h.frameSnapshot(queue[21])
    assert.equal(view.stateCount, 1073665)
    return { proof, view, snapshot }
  }
  const a = sample(dir)
  const b = sample(secondDir)
  const tryWitness = (snapshot, proof) => makePw2BlockCatalogWitness(snapshot,
    proof.authority, proof.stateMap, proof.manifest, proof.bodies)
  if (a.proof.authority.equals(b.proof.authority)) {
    assert.equal(a.view.stateNameRunSha256, b.view.stateNameRunSha256)
    t.diagnostic('Both stock boots assigned the same registry and state order')
  } else {
    assert.notEqual(a.view.stateNameRunSha256, b.view.stateNameRunSha256)
    assert.throws(() => tryWitness(b.snapshot, a.proof), /authority disagrees with Forge snapshot/)
    assert.throws(() => tryWitness(a.snapshot, b.proof), /authority disagrees with Forge snapshot/)
    assert.throws(() => tryWitness(b.snapshot, { ...b.proof, stateMap: a.proof.stateMap }), /run.*order|ordering/i)
    assert.throws(() => tryWitness(a.snapshot, { ...a.proof, stateMap: b.proof.stateMap }), /run.*order|ordering/i)
    t.diagnostic('Stock boots assigned different IDs; both exact matches pass and both cross-boot swaps fail')
  }
})
