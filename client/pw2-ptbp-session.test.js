'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { integer, list, str } = require('./codecs')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab, FLUID_TYPE } = require('./pw2-detached-replay-test-fixture')

const dir = process.env.OMNI_PW2_PTBP_SESSION_DIR
const { lab, capture, frames, stockStart, orderedLab, readEvidence, readCatalogEvidence,
  assertNativeView, progress, refused, absentSnapshot, swapFirstIds } = createPw2DetachedReplayLab(dir)

const stages = [
  { registry: 'minecraft:particle_type', count: 731, option: 'localParticleTypeRegistryEvidence',
    getter: 'getLocalParticleTypeRegistry', receipt: 'particleTypes', keys: ['authority', 'manifest', 'bodies'] },
  { registry: 'twilightforest:tiny_bird_variant', count: 4, option: 'localTinyBirdVariantRegistryEvidence',
    getter: 'getLocalTinyBirdVariantRegistry', receipt: 'tinyBirdVariants', keys: ['manifest', 'samples'] },
  { registry: 'minecraft:painting_variant', count: 160, option: 'localPaintingVariantRegistryEvidence',
    getter: 'getLocalPaintingVariantRegistry', receipt: 'paintingVariants', keys: ['manifest', 'bodies'] }
]

function specimens (files, maxBytes) {
  return Object.fromEntries(files.map(file => [file, capture(file, maxBytes)]))
}

function readLane (end) {
  const evidence = {}
  if (end >= 0) {
    const { PW2_PARTICLE_TYPE_AUTHORITY_MAX, PW2_PARTICLE_TYPE_SAMPLES_MAX,
      PW2_PARTICLE_TYPE_BODY_MAX, PW2_PARTICLE_TYPE_SAMPLE_FILES } = require('./pw2-particle-type')
    evidence[stages[0].option] = {
      authority: capture('particle-type-authority.tsv', PW2_PARTICLE_TYPE_AUTHORITY_MAX),
      manifest: capture('particle-type-samples.tsv', PW2_PARTICLE_TYPE_SAMPLES_MAX),
      bodies: specimens(PW2_PARTICLE_TYPE_SAMPLE_FILES, PW2_PARTICLE_TYPE_BODY_MAX)
    }
  }
  if (end >= 1) {
    const { PW2_TF_TINY_BIRD_VARIANT_MAX_MANIFEST, PW2_TF_TINY_BIRD_VARIANT_MAX_BODY,
      PW2_TF_TINY_BIRD_VARIANT_FILES } = require('./pw2-tf-tiny-bird-variant')
    evidence[stages[1].option] = {
      manifest: capture('tf-tiny-bird-variants.tsv', PW2_TF_TINY_BIRD_VARIANT_MAX_MANIFEST),
      samples: specimens(PW2_TF_TINY_BIRD_VARIANT_FILES, PW2_TF_TINY_BIRD_VARIANT_MAX_BODY)
    }
  }
  if (end >= 2) {
    const { PW2_PAINTING_VARIANT_MAX_MANIFEST, PW2_PAINTING_VARIANT_MAX_BODIES } = require('./pw2-painting-variant')
    evidence[stages[2].option] = {
      manifest: capture('pw2-painting-variants.tsv', PW2_PAINTING_VARIANT_MAX_MANIFEST),
      bodies: capture('pw2-painting-variant-data.bin', PW2_PAINTING_VARIANT_MAX_BODIES)
    }
  }
  return evidence
}

function replay (queue, index, options = {}) {
  return orderedLab({ ...readEvidence(queue), ...readCatalogEvidence(2), ...readLane(index), ...options })
}

test('particle, tiny bird, and painting evidence cannot be supplied to a real client or by a policy', () => {
  for (const { registry, option, getter, keys } of stages) {
    const evidence = Object.fromEntries(keys.map(key => [key, Buffer.of(0)]))
    for (const state of [{ socket: {} }, { setSocket () {} }, { version: '1.20.2' }]) {
      assert.throws(() => lab({ [option]: evidence }, state), /exclusive PW2 .* evidence on an in-memory client/)
    }
    for (const bad of [null, {}, { ...evidence, [Symbol('extra')]: true },
      { ...evidence, get manifest () { assert.fail('evidence accessor ran') } }]) {
      assert.throws(() => lab({ [option]: bad }), /exclusive PW2 .* evidence on an in-memory client/)
    }
    const policy = buildPolicy({ registries: { [registry]: 'other' } },
      { registries: { [registry]: { version: 'other', install () {} } } })
    assert.throws(() => lab({ policy, [option]: evidence }), /exclusive PW2 .* evidence on an in-memory client/)
    assert.equal(lab({}).session[getter](), undefined)
  }
})

for (const [index, stage] of stages.entries()) {
  const ordinal = 18 + index
  test('same-boot original replay through ' + ordinal + ': ' + stage.registry + ' before ACK', { skip: !dir }, t => {
    const queue = frames()
    const frame = queue[ordinal - 1]
    const next = queue[ordinal]
    assert.equal(frame.name, stage.registry)
    assert.equal(next.name, stages[index + 1]?.registry ?? FLUID_TYPE)
    const provided = readLane(index)
    const run = replay(queue, index, {
      ...provided, localPlayObservers: new Map([['minecraft:brand', () => assert.fail('No PLAY')]])
    })
    const baseline = stockStart(undefined)
    assert.deepEqual(run.sent.find(receipt => receipt.id === 2).body, baseline.sent.find(receipt => receipt.id === 2).body)
    for (const fixture of Object.values(provided)) {
      for (const buffer of Object.values(fixture).flatMap(value => Buffer.isBuffer(value) ? [value] : Object.values(value))) buffer.fill(0)
    }
    progress(run, queue.slice(0, ordinal - 1))
    assert.equal(run.session[stage.getter](), undefined)
    progress(run, [frame])
    const view = run.session[stage.getter]()
    assert.equal(run.sent.at(-1)[stage.receipt], view)
    assertNativeView(view, frame, stage.count)
    if (index === 0) {
      assert.equal(view.behaviorApplied, false)
      assert.deepEqual(view.observations.map(row => row.type.name), ['minecraft:flame', 'minecraft:dust', 'create:air_flow'])
    } else if (index === 1) {
      assert.equal(view.observations.length, 4)
      assert.equal(view.getByName('twilightforest:blue').texture, 'twilightforest:textures/model/tinybirdblue.png')
    } else {
      assert.equal(view.behaviorApplied, false)
      const kebab = view.getByName('minecraft:kebab')
      assert.deepEqual([kebab.width, kebab.height], [16, 16])
      assert.equal(view.decodeDataValue(view.encodeDataValue(kebab)), kebab)
    }
    for (const later of stages.slice(index + 1)) assert.equal(run.session[later.getter](), undefined)
    assert.throws(() => run.session.validatePlayStart({}), /Missing registry snapshots/)
    refused(run, next, { code: 'UNSUPPORTED_REGISTRY', message: /No local registry decoder/ })
    t.diagnostic(ordinal + '/28 exact registries; withheld reply for ' + next.name + '; no PLAY')
  })

  test(stage.registry + ' cannot borrow another native proof or accept stale, missing, or late-socket evidence', { skip: !dir }, () => {
    const queue = frames(); const frame = queue[ordinal - 1]
    const previous = { ...readEvidence(queue), ...readCatalogEvidence(2) }
    const proof = readLane(index)
    const standalone = lab({ [stage.option]: proof[stage.option] })
    standalone.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([FLUID_TYPE], str), integer(0)]))
    assert.equal(standalone.sent.length, 0)
    assert.equal(standalone.failures[0]?.code, 'UNSUPPORTED_REGISTRY')
    assert.ok(standalone.failures[0]?.message.includes('does not advertise ' + stage.registry))
    for (const mode of ['missing', 'wrong IDs', 'duplicate IDs', 'truncated', 'trailing', 'order', 'late socket', 'late setSocket', 'late report']) {
      let run
      run = orderedLab({
        ...previous, ...proof,
        report (kind, info) {
          if (mode === 'late report' && kind === 'forge_registry' && info.name === stage.registry) run.client.socket = {}
        }
      })
      progress(run, queue.slice(0, ordinal - (mode === 'order' ? 2 : 1)))
      if (mode === 'late socket') run.client.socket = {}
      if (mode === 'late setSocket') run.client.setSocket = () => {}
      const body = mode === 'missing' ? absentSnapshot(frame.name)
        : mode === 'wrong IDs' || mode === 'duplicate IDs' ? swapFirstIds(frame.body, mode === 'duplicate IDs')
          : mode === 'truncated' ? frame.body.subarray(0, -1)
            : mode === 'trailing' ? Buffer.concat([frame.body, Buffer.of(0)]) : frame.body
      refused(run, frame, { body })
      assert.equal(run.session[stage.getter](), undefined, mode)
    }
    const artifacts = proof[stage.option]
    const altered = index < 2 ? Object.values(artifacts.bodies ?? artifacts.samples)[0] : artifacts.bodies
    altered[0] ^= 1
    let run
    try {
      run = orderedLab({ ...previous, ...proof })
    } catch (err) {
      assert.match(err.message, /particle|bird|painting|manifest|DataValue|sample|specimen/i)
      return
    }
    progress(run, queue.slice(0, ordinal - 1))
    refused(run, frame, { code: 'UNSUPPORTED_REGISTRY' })
    assert.equal(run.session[stage.getter](), undefined)
  })
}

test('fluid type replay is an explicit opt-in and cannot borrow detached #14 evidence as a registry install', () => {
  for (const opt of [true, false, null, {}, 'true']) {
    assert.throws(() => lab({ localFluidTypeRegistryReplay: opt }),
      /exclusive PW2 fluid type evidence on an in-memory client with the original fluid witness/)
  }
  assert.equal(lab({}).session.getLocalFluidTypeRegistry(), undefined)
})

test('optional original frame 21 installs 25 fluid types from the exact prior 52-fluid view', { skip: !dir }, t => {
  const queue = frames()
  const frame = queue[20]
  assert.equal(frame.name, FLUID_TYPE)
  assert.equal(queue[21].name, 'minecraft:block')
  const f = replay(queue, 2, { localFluidTypeRegistryReplay: true })
  progress(f, queue.slice(0, 20))
  assert.equal(f.session.getLocalFluidTypeRegistry(), undefined)
  progress(f, [frame])
  const types = f.session.getLocalFluidTypeRegistry()
  const fluids = f.session.getLocalFluidRegistry()
  assert.equal(f.sent.at(-1).fluidTypes, types)
  const entries = assertNativeView(types, frame, 25)
  assert.equal(types.relationCount, 52)
  let relationCount = 0
  for (const [name, id] of entries) {
    const matches = types.fluidsForType(name)
    assert.ok(matches.length && Object.isFrozen(matches))
    assert.equal(types.fluidsForType(id), matches)
    for (const row of matches) {
      assert.equal(fluids.getById(row.id), row)
      assert.equal(fluids.typeForFluid(row.id), types.getById(id))
    }
    relationCount += matches.length
  }
  assert.equal(relationCount, 52)
  assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
  refused(f, queue[21], { code: 'UNSUPPORTED_REGISTRY', message: /No local registry decoder for minecraft:block/ })
  t.diagnostic('21/28 exact registries; 25 actual native types reverse-index all 52 prior fluid identities, no PLAY')
})

test('optional frame 21 refuses missing or mismatched input, early frame or late socket', { skip: !dir }, () => {
  const queue = frames()
  const frame = queue[20]
  const opts = { ...readEvidence(queue), ...readCatalogEvidence(2), ...readLane(2), localFluidTypeRegistryReplay: true }
  for (const mode of ['missing', 'swapped', 'out-of-order', 'report-socket']) {
    let f
    f = orderedLab({ ...opts, report (kind, details) {
      if (mode === 'report-socket' && kind === 'forge_registry' && details.name === FLUID_TYPE) f.client.socket = {}
    } })
    progress(f, queue.slice(0, mode === 'out-of-order' ? 19 : 20))
    const body = mode === 'missing' ? absentSnapshot(FLUID_TYPE)
      : mode === 'swapped' ? swapFirstIds(frame.body) : frame.body
    refused(f, frame, { body, code: 'UNSUPPORTED_REGISTRY' })
    assert.equal(f.session.getLocalFluidTypeRegistry(), undefined)
  }
})
