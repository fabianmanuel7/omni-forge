'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { integer, list, str } = require('./codecs')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab, FLUID_TYPE } = require('./pw2-detached-replay-test-fixture')

const dir = process.env.OMNI_PW2_LAST_REGISTRIES_SESSION_DIR
const { lab, capture, frames, orderedLab, stockStart, readEvidence, readCatalogEvidence, readPtbpEvidence,
  readBlockSerializerEvidence, frameSnapshot, progress, refused, absentSnapshot, swapFirstIds } = createPw2DetachedReplayLab(dir)

const stages = [
  { registry: 'minecraft:mob_effect', count: 149, stem: 'MobEffect', receipt: 'mobEffects', keys: ['authority', 'manifest', 'bodies'] },
  { registry: 'lrtactical:throwable_type', count: 5, stem: 'ThrowableType', receipt: 'throwableTypes', keys: ['authority', 'manifest', 'packSync'] },
  { registry: 'twilightforest:dwarf_rabbit_variant', count: 3, stem: 'DwarfRabbitVariant', receipt: 'dwarfRabbitVariants', keys: ['manifest', 'samples'] },
  { registry: 'minecraft:enchantment', count: 140, stem: 'Enchantment', receipt: 'enchantments', keys: ['authority', 'manifest', 'bodies'] },
  { registry: 'minecraft:entity_type', count: 1216, stem: 'EntityType', receipt: 'entityTypes', keys: ['authority', 'manifest', 'bodies'] }
].map(stage => ({ ...stage, option: 'local' + stage.stem + 'RegistryEvidence', getter: 'getLocal' + stage.stem + 'Registry' }))

const specimens = (files, max) => Object.fromEntries(files.map(file => [file, capture(file, max)]))
const prior = queue => ({ ...readEvidence(queue), ...readCatalogEvidence(2), ...readPtbpEvidence(), ...readBlockSerializerEvidence() })

function evidence (end) {
  const out = {}
  if (end >= 0) {
    const m = require('./pw2-mob-effect')
    out[stages[0].option] = {
      authority: capture('pw2-mob-effect-authority.tsv', m.PW2_MOB_EFFECT_MAX_AUTHORITY),
      manifest: capture('pw2-mob-effect-samples.tsv', m.PW2_MOB_EFFECT_MAX_MANIFEST),
      bodies: capture('pw2-mob-effect-data.bin', m.PW2_MOB_EFFECT_MAX_BODIES)
    }
  }
  if (end >= 1) {
    const t = require('./pw2-throwable-type')
    out[stages[1].option] = {
      authority: capture('throwable-type-authority.tsv', t.PW2_THROWABLE_TYPE_AUTHORITY_MAX),
      manifest: capture('throwable-type-samples.tsv', t.PW2_THROWABLE_TYPE_SAMPLES_MAX),
      packSync: capture('throwable-type-pack-sync.bin', t.PW2_THROWABLE_TYPE_PACK_BYTES)
    }
  }
  if (end >= 2) {
    const r = require('./pw2-tf-dwarf-rabbit-variant')
    out[stages[2].option] = {
      manifest: capture('tf-dwarf-rabbit-variants.tsv', r.PW2_TF_DWARF_RABBIT_VARIANT_MAX_MANIFEST),
      samples: specimens(r.PW2_TF_DWARF_RABBIT_VARIANT_FILES, r.PW2_TF_DWARF_RABBIT_VARIANT_MAX_BODY)
    }
  }
  if (end >= 3) {
    const n = require('./pw2-enchantment')
    out[stages[3].option] = {
      authority: capture('enchantment-authority.tsv', n.PW2_ENCHANTMENT_AUTHORITY_MAX),
      manifest: capture('enchantment-samples.tsv', n.PW2_ENCHANTMENT_SAMPLES_MAX),
      bodies: specimens(n.PW2_ENCHANTMENT_SAMPLE_FILES, n.PW2_ENCHANTMENT_BODY_MAX)
    }
  }
  if (end >= 4) {
    const e = require('./pw2-entity-type')
    out[stages[4].option] = {
      authority: capture('pw2-entity-type-authority.tsv', e.PW2_ENTITY_TYPE_MAX_AUTHORITY),
      manifest: capture('pw2-entity-type-samples.tsv', e.PW2_ENTITY_TYPE_MAX_MANIFEST),
      bodies: capture('pw2-entity-type-data.bin', e.PW2_ENTITY_TYPE_MAX_BODIES)
    }
  }
  return out
}

function proveObservations (index, view) {
  if (index === 0) {
    assert.deepEqual(view.observations.map(r => [r.effect.name, r.amplifier, r.duration]),
      [['minecraft:speed', 0, 85], ['alexscaves:sugar_rush', 2, 300], ['yungscavebiomes:buffeted', 7, 640]])
    assert.ok(view.observations.every(r => r.factor === null))
  } else if (index === 1) {
    assert.equal(view.behaviorApplied, false)
    assert.equal(view.assets.length, 6)
    assert.equal(view.sync.groupCount, 3)
    assert.equal(view.sync.byteLength, 9286)
    for (const { asset, type } of view.assets) assert.equal(view.getTypeForAsset(asset), type)
  } else if (index === 2) {
    assert.equal(view.metadata.serializerId, 4)
    assert.deepEqual(view.observations.map(r => r.variant.name), ['twilightforest:brown', 'twilightforest:dutch', 'twilightforest:white'])
    assert.equal(view.getByName('twilightforest:dutch').texture, 'twilightforest:textures/model/bunnydutch.png')
  } else if (index === 3) {
    assert.equal(view.behaviorApplied, false)
    assert.deepEqual(view.observations.map(r => [r.name, r.level]), [['minecraft:aqua_affinity', 1], ['create:capacity', 2]])
  } else {
    assert.deepEqual(view.observations.map(r => r.type.name), ['minecraft:bee', 'alexscaves:grottoceratops'])
    assert.deepEqual(view.observations[1].motion, [4000, -1000, 2000])
  }
}

test('all five final proofs require exact evidence on an exclusive socket-free 1.20.1 client', () => {
  for (const { registry, option, getter, keys } of stages) {
    const shape = Object.fromEntries(keys.map(key => [key, Buffer.of(0)]))
    for (const properties of [{ socket: {} }, { setSocket () {} }, { version: '1.20.2' }]) {
      assert.throws(() => lab({ [option]: shape }, properties), /exclusive PW2 .* evidence on an in-memory client/)
    }
    for (const invalid of [null, {}, { ...shape, [Symbol('extra')]: true },
      { ...shape, get manifest () { assert.fail('Should not invoke accessor') } }]) {
      assert.throws(() => lab({ [option]: invalid }), /exclusive PW2 .* evidence on an in-memory client/)
    }
    const policy = buildPolicy({ registries: { [registry]: 'other' } },
      { registries: { [registry]: { version: 'other', install () {} } } })
    assert.throws(() => lab({ policy, [option]: shape }), /exclusive PW2 .* evidence on an in-memory client/)
    assert.equal(lab({}).session[getter](), undefined)
  }
})

for (const [index, stage] of stages.entries()) {
  const ordinal = 24 + index
  test('same-boot original queue through ' + ordinal + ': ' + stage.registry + ' installs before reply', { skip: !dir }, t => {
    const queue = frames()
    const frame = queue[ordinal - 1]
    assert.equal(frame.name, stage.registry)
    const provided = evidence(index)
    const f = orderedLab({ ...prior(queue), ...provided,
      localPlayObservers: new Map([['minecraft:brand', () => assert.fail('PLAY observer must never run')]]) })
    const baseline = stockStart(undefined)
    assert.deepEqual(f.sent.find(r => r.id === 2).body, baseline.sent.find(r => r.id === 2).body)
    for (const artifact of Object.values(provided)) {
      for (const value of Object.values(artifact)) {
        if (Buffer.isBuffer(value)) value.fill(0)
        else for (const body of Object.values(value)) body.fill(0)
      }
    }
    const before = f.sent.length
    progress(f, queue.slice(0, ordinal - 1))
    assert.equal(f.session[stage.getter](), undefined)
    progress(f, [frame])
    assert.equal(f.sent.length, before + ordinal)
    const view = f.session[stage.getter]()
    assert.equal(f.sent.at(-1)[stage.receipt], view)
    assert.ok(Object.isFrozen(view))
    assert.equal(view.registry, stage.registry)
    const { entries } = frameSnapshot(frame)
    assert.equal(entries.size, stage.count)
    assert.equal(view.count, stage.count)
    for (const [name, id] of entries) {
      assert.equal(view.getByName(name)?.id, id)
      assert.equal(view.getById(id)?.name, name)
    }
    proveObservations(index, view)
    if (ordinal < queue.length) {
      for (const later of stages.slice(index + 1)) assert.equal(f.session[later.getter](), undefined)
      assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
      const next = queue[ordinal]
      assert.equal(next.name, stages[index + 1].registry)
      refused(f, next, { code: 'UNSUPPORTED_REGISTRY', message: /No local registry decoder/ })
      t.diagnostic(ordinal + '/28 exact registries; no reply for ' + next.name + ' and no PLAY')
    } else {
      assert.equal(queue.length, 28)
      assert.throws(() => f.session.validatePlayStart({ get dimensionCodec () { assert.fail('PLAY packet must not be read') } }),
        err => err.code === 'UNSUPPORTED_PLAY_CHANNEL' && /do not permit PLAY entry/.test(err.message))
      f.client.emit('custom_payload', { channel: 'minecraft:brand', data: str('detached-test') })
      assert.equal(f.sent.length, before + 28)
      assert.equal(f.failures.length, 1)
      assert.equal(f.failures[0].code, 'UNSUPPORTED_PLAY_CHANNEL')
      t.diagnostic('28/28 exact original FML registry replies; forced refusal of PLAY entry and ordinary custom payload still verified')
    }
  })

  test(stage.registry + ' rejects unsupported proof, absent or altered snapshot, disorder, and late socket', { skip: !dir }, () => {
    const queue = frames()
    const frame = queue[ordinal - 1]
    const original = evidence(index)
    const proof = original[stage.option]
    const originalPrior = prior(queue)
    const noModList = lab({ [stage.option]: proof })
    noModList.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([FLUID_TYPE], str), integer(0)]))
    assert.equal(noModList.sent.length, 0)
    assert.equal(noModList.failures[0]?.code, 'UNSUPPORTED_REGISTRY')
    assert.ok(noModList.failures[0]?.message.includes('does not advertise ' + stage.registry))

    for (const mode of ['absent', 'swapped', 'duplicate', 'truncated', 'trailing', 'out of order', 'late socket', 'late report', 'stale proof']) {
      const altered = { ...proof }
      if (mode === 'stale proof') {
        const key = stage.keys.includes('authority') ? 'authority' : 'manifest'
        altered[key] = Buffer.from(proof[key])
        altered[key][0] ^= 1
      }
      let f
      try {
        f = orderedLab({ ...originalPrior, ...original, [stage.option]: mode === 'stale proof' ? altered : proof,
          report (kind, details) {
            if (mode === 'late report' && kind === 'forge_registry' && details.name === stage.registry) f.client.socket = {}
          } })
      } catch (err) {
        if (mode !== 'stale proof') throw err
        assert.match(err.message, /mob effect|throwable type|rabbit|enchantment|entity type/i)
        continue
      }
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
