'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { integer, list, str } = require('./codecs')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab, catalogLane, AUGMENT, ENFORCEMENT, MENU, AE, FLUID, FLUID_TYPE } =
  require('./pw2-detached-replay-test-fixture')

const catalogRoot = process.env.OMNI_PW2_AERS_SESSION_DIR
const root = catalogRoot || process.env.OMNI_PW2_AE_FLUID_SESSION_DIR
const { lab, orderedLab, stockStart, frames, readEvidence, readCatalogEvidence, assertNativeView, frameSnapshot, ack,
  progress, refused, absentSnapshot, swapFirstIds, readInventoryEvidence, menuEvidence, readAeEvidence,
  readFluidEvidence } = createPw2DetachedReplayLab(root)

test('AE key and fluid proof options are exclusive, exact-shape and only for an in-memory client', () => {
  for (const { registry, key, view, evidence } of [
    { registry: AE, key: 'localAeKeyRegistryEvidence', view: 'getLocalAeKeyRegistry',
      evidence: { authority: Buffer.of(0), manifest: Buffer.of(0), samples: {} } },
    { registry: FLUID, key: 'localFluidRegistryEvidence', view: 'getLocalFluidRegistry',
      evidence: { fluidFrame: Buffer.of(0), fluidTypeFrame: Buffer.of(0), relations: Buffer.of(0), authority: Buffer.of(0) } }
  ]) {
    for (const other of [{ socket: {} }, { setSocket () {} }, { version: '1.20.2' }]) {
      assert.throws(() => lab({ [key]: evidence }, other), /exclusive PW2 .* evidence on an in-memory client/)
    }
    for (const bad of [null, {}, { ...evidence, [Symbol('extra')]: true }, { ...evidence, get authority () { throw new Error('not called') } }]) {
      assert.throws(() => lab({ [key]: bad }), /exclusive PW2 .* evidence on an in-memory client/)
    }
    const policy = buildPolicy({ registries: { [registry]: 'other' } },
      { registries: { [registry]: { version: 'other', install () {} } } })
    assert.throws(() => lab({ policy, [key]: evidence }), /exclusive PW2 .* evidence on an in-memory client/)
    assert.equal(lab({}).session[view](), undefined)
  }
})

test('original isolated queue passes 14 of 28 registries, then refuses Aether without reply', { skip: !root }, t => {
  const queue = frames()
  const options = readEvidence(queue)
  const f = orderedLab(options)
  const baseline = stockStart(undefined)
  assert.deepEqual(f.sent.find(reply => reply.id === 2).body, baseline.sent.find(reply => reply.id === 2).body,
    'no additional channel or hash is advertised')
  // The caller cannot substitute a different original sample after attaching.
  for (const value of Object.values(options.localFluidRegistryEvidence)) value.fill(0)
  for (const [key, value] of Object.entries(options.localAeKeyRegistryEvidence)) {
    if (key === 'samples') for (const body of Object.values(value)) body.fill(0)
    else value.fill(0)
  }
  assert.deepEqual(queue.slice(10, 15).map(frame => frame.name),
    [ENFORCEMENT, MENU, AE, FLUID, 'aether:advancement_sound_override'])
  for (const frame of queue.slice(0, 14)) {
    const n = f.sent.length
    f.emit(frame.id, frame.body)
    ack(f, frame, n)
    const receipt = f.sent.at(-1)
    if (frame.ordinal === 1) assert.ok(receipt.typed[0], 'command schema installed before reply')
    if (frame.ordinal >= 2 && frame.ordinal <= 7) {
      assert.equal(receipt.typed[frame.ordinal - 1]?.count, [5, 18, 17064, 104, 1, 667][frame.ordinal - 2])
    }
    if (frame.name === AUGMENT) assertNativeView(receipt.augment, frame, 13)
    if (frame.name === ENFORCEMENT) assertNativeView(receipt.enforcement, frame, 5)
    if (frame.name === MENU) assertNativeView(receipt.menu, frame, 257)
    if (frame.name === AE) {
      assert.equal(receipt.ae, f.session.getLocalAeKeyRegistry())
      assertNativeView(receipt.ae, frame, 2)
      assert.equal(receipt.fluid, undefined, 'the detached fluid witness is not installed')
      t.diagnostic('13/28: checked two AE key types and five original detached key/stack bodies before reply')
    }
    if (frame.name === FLUID) {
      assert.equal(receipt.fluid, f.session.getLocalFluidRegistry())
      const entries = assertNativeView(receipt.fluid, frame, 52)
      assert.equal(receipt.fluid.relationCount, entries.size)
      for (const [name, id] of entries) {
        const relation = receipt.fluid.typeForFluid(id)
        assert.ok(relation && Object.isFrozen(relation))
        assert.equal(receipt.fluid.typeForFluid(name), relation)
      }
      for (const kind of ['lava', 'water']) {
        const vanilla = receipt.fluid.typeForFluid('minecraft:' + kind)
        assert.equal(vanilla.name, 'minecraft:' + kind)
        assert.equal(receipt.fluid.typeForFluid('minecraft:flowing_' + kind), vanilla)
        assert.equal(receipt.fluid.typeForFluid('securitycraft:fake_' + kind), vanilla)
        assert.notEqual(receipt.fluid.getByName('securitycraft:fake_' + kind).id, receipt.fluid.getByName('minecraft:' + kind).id)
      }
      t.diagnostic('14/28: installed exactly 52 original fluid IDs and verified all native relations')
    }
  }
  const stopped = queue[14]
  const { entries } = frameSnapshot(stopped)
  assert.equal(entries.size, 5)
  refused(f, stopped, { code: 'UNSUPPORTED_REGISTRY', message: /No local registry decoder for aether:advancement_sound_override/ })
  assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
  t.diagnostic('15/28: stopped at aether:advancement_sound_override without reply; no player or PLAY session')
})

test('AE refuses missing dependency state and the configured pair refuses out-of-order fluid state', { skip: !root }, () => {
  const queue = frames()
  const { localAeKeyRegistryEvidence, localFluidRegistryEvidence } = readEvidence(queue)
  const withFluidOnly = stockStart(undefined, { localAeKeyRegistryEvidence, localFluidRegistryEvidence })
  refused(withFluidOnly, queue[12], { code: 'UNSUPPORTED_REGISTRY', message: /requires an installed item registry and detached fluid authority/ })
  assert.equal(withFluidOnly.session.getLocalAeKeyRegistry(), undefined)
  const withItemOnly = stockStart(undefined, { localAeKeyRegistryEvidence, localInventoryRegistryEvidence: readInventoryEvidence() })
  progress(withItemOnly, [queue[3]])
  refused(withItemOnly, queue[12], { code: 'UNSUPPORTED_REGISTRY', message: /requires an installed item registry and detached fluid authority/ })
  assert.equal(withItemOnly.session.getLocalAeKeyRegistry(), undefined)
  const outOfOrder = stockStart(undefined, { localAeKeyRegistryEvidence, localFluidRegistryEvidence })
  refused(outOfOrder, queue[13], { code: 'UNSUPPORTED_REGISTRY', message: /Expected the verified AE key registry before fluids/ })
  assert.equal(outOfOrder.session.getLocalFluidRegistry(), undefined)
})

test('detached PW2 replay cannot fall back to a vanilla fluid subset or a missing AE snapshot', { skip: !root }, () => {
  const queue = frames()
  const fallbacks = [
    [queue[12], queue[12].body],
    [queue[12], absentSnapshot(AE)],
    [queue[13], queue[13].body],
    [queue[13], absentSnapshot(FLUID)],
    [queue[13], Buffer.concat([integer(3), str(FLUID), Buffer.of(1), integer(1),
      str('minecraft:water'), integer(1), integer(0), integer(0), integer(0)])]
  ]
  for (const [frame, body] of fallbacks) {
    const f = stockStart(undefined, { localMenuRegistryEvidence: menuEvidence() })
    refused(f, frame, { body, code: 'UNSUPPORTED_REGISTRY', message: /No local registry decoder for/ })
    assert.equal(f.session.getLocalAeKeyRegistry(), undefined)
    assert.equal(f.session.getLocalFluidRegistry(), undefined)
  }
})

test('changed native AE bytes and malformed fluid witnesses fail without replacing state', { skip: !root }, () => {
  const queue = frames()
  const ae = readAeEvidence()
  ae.samples['ae-key-fluid.bin'][0] ^= 1
  const f = stockStart(undefined, { localAeKeyRegistryEvidence: ae,
    localFluidRegistryEvidence: readFluidEvidence(queue), localInventoryRegistryEvidence: readInventoryEvidence() })
  progress(f, [queue[3]])
  refused(f, queue[12], { code: 'UNSUPPORTED_REGISTRY' })
  assert.equal(f.session.getLocalAeKeyRegistry(), undefined)
  for (const changed of ['authority', 'relations', 'fluidFrame', 'fluidTypeFrame']) {
    const fluid = readFluidEvidence(queue)
    if (changed.endsWith('Frame')) fluid[changed] = swapFirstIds(fluid[changed])
    else fluid[changed][0] ^= 1
    assert.throws(() => stockStart(undefined, { localFluidRegistryEvidence: fluid }))
  }
})

for (const [index, registry, view] of [[12, AE, 'getLocalAeKeyRegistry'], [13, FLUID, 'getLocalFluidRegistry']]) {
  test(registry + ' refuses absent and changed snapshots, duplicate IDs, and sockets attached late', { skip: !root }, () => {
    const queue = frames()
    const frame = queue[index]
    assert.equal(frame.name, registry)
    for (const mode of ['missing', 'truncated', 'trailing', 'swapped', 'duplicate-wrapper', 'socket', 'setSocket', 'report']) {
      let f
      f = stockStart(undefined, { ...readEvidence(queue), localInventoryRegistryEvidence: readInventoryEvidence(),
        report (kind, details) {
          if (mode === 'report' && kind === 'forge_registry' && details.name === registry) f.client.socket = {}
        } })
      progress(f, index === 12 ? [queue[3]] : [queue[3], queue[12]])
      if (mode === 'socket') f.client.socket = {}
      if (mode === 'setSocket') f.client.setSocket = () => {}
      const body = mode === 'missing' ? absentSnapshot(registry)
        : mode === 'swapped' ? swapFirstIds(frame.body)
          : mode === 'truncated' ? frame.body.subarray(0, -1)
            : mode === 'trailing' ? Buffer.concat([frame.body, Buffer.of(0)])
              : frame.body
      refused(f, frame, { body, id: mode === 'duplicate-wrapper' ? 2 : frame.id })
      assert.equal(f.session[view](), undefined, mode)
    }
    const repeated = stockStart(undefined, { ...readEvidence(queue), localInventoryRegistryEvidence: readInventoryEvidence() })
    progress(repeated, index === 12 ? [queue[3], frame] : [queue[3], queue[12], frame])
    refused(repeated, frame, { id: frame.id + 99, code: 'INVALID_FML_SEQUENCE' })
  })
}

test('native witnesses require their ModList entries and cannot turn on a PLAY listener', { skip: !root }, () => {
  const queue = frames()
  const evidence = readEvidence(queue)
  for (const [registry, key] of [[AE, 'localAeKeyRegistryEvidence'], [FLUID, 'localFluidRegistryEvidence']]) {
    const unlisted = lab({ [key]: evidence[key] })
    unlisted.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([MENU], str), integer(0)]))
    assert.equal(unlisted.sent.length, 0)
    assert.equal(unlisted.failures[0].code, 'UNSUPPORTED_REGISTRY')
    assert.ok(unlisted.failures[0].message.includes('does not advertise ' + registry))
  }
  const f = stockStart(undefined, { ...evidence, localInventoryRegistryEvidence: readInventoryEvidence(),
    localPlayObservers: new Map([['minecraft:brand', () => assert.fail('no PLAY handlers may be installed')]]) })
  progress(f, [queue[3], queue[12], queue[13]])
  const n = f.sent.length
  f.client.emit('custom_payload', { channel: 'minecraft:brand', data: str('observation-only') })
  assert.equal(f.sent.length, n)
  assert.equal(f.failures[0].code, 'UNSUPPORTED_PLAY_CHANNEL')
})

test('detached fluid evidence never installs the later fluid type registry or permits PLAY entry', { skip: !root }, () => {
  const queue = frames()
  const unhandled = queue.find(frame => frame.name === FLUID_TYPE)
  const f = stockStart(undefined, { localFluidRegistryEvidence: readFluidEvidence(queue) })
  progress(f, [queue[13]])
  refused(f, unhandled, { body: absentSnapshot(FLUID_TYPE), code: 'UNSUPPORTED_REGISTRY',
    message: /No local registry decoder for forge:fluid_type/ })

  const isolated = lab({ localFluidRegistryEvidence: readFluidEvidence(queue) })
  isolated.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([FLUID], str), integer(0)]))
  assert.equal(isolated.sent.length, 1)
  progress(isolated, [queue[13]])
  assert.throws(() => isolated.session.validatePlayStart({}), /PW2 catalog proofs do not permit PLAY entry/)
})

test('Aether, recipe and sound proof opts are exclusive and socketless even before loading evidence', () => {
  for (const { name, option, getter, keys } of catalogLane) {
    const shape = Object.fromEntries(keys.map(k => [k, Buffer.of(0)]))
    const badPolicy = buildPolicy({ registries: { [name]: 'other' } },
      { registries: { [name]: { version: 'other', install () {} } } })
    assert.throws(() => lab({ policy: badPolicy, [option]: shape }), /exclusive PW2 .* evidence on an in-memory client/)
    for (const properties of [{ socket: {} }, { setSocket () {} }, { version: '1.20.2' }]) {
      assert.throws(() => lab({ [option]: shape }, properties), /exclusive PW2 .* evidence on an in-memory client/)
    }
    for (const bad of [null, {}, { ...shape, unexpected: true }, { ...shape, [Symbol('unexpected')]: 0 },
      { ...shape, get authority () { assert.fail('No accessors') } }]) {
      assert.throws(() => lab({ [option]: bad }), /exclusive PW2 .* evidence on an in-memory client/)
    }
    assert.equal(lab({}).session[getter](), undefined)
  }
})

for (const [index, lane] of catalogLane.entries()) {
  const ordinal = index + 15
  test('original queue through ' + ordinal + ': ' + lane.name + ' is installed before the detached reply', { skip: !catalogRoot }, t => {
    const queue = frames()
    const [frame, next] = queue.slice(ordinal - 1, ordinal + 1)
    assert.equal(frame.name, lane.name)
    const opts = readCatalogEvidence(index)
    const f = orderedLab({ ...readEvidence(queue), ...opts,
      localPlayObservers: new Map([['minecraft:brand', () => assert.fail('No PLAY observation')]]) })
    const baseline = stockStart(undefined)
    assert.deepEqual(f.sent.find(r => r.id === 2).body, baseline.sent.find(r => r.id === 2).body)
    // Caller-side mutation after attaching cannot supply a different proof.
    for (const evidence of Object.values(opts)) {
      for (const buffer of Object.values(evidence).flatMap(value => Buffer.isBuffer(value) ? [value] : Object.values(value))) buffer.fill(0)
    }
    progress(f, queue.slice(0, ordinal - 1))
    assert.equal(f.session[lane.getter](), undefined)
    progress(f, [frame])
    const receipt = f.sent.at(-1)[lane.receipt]
    assert.equal(receipt, f.session[lane.getter]())
    assert.ok(Object.isFrozen(receipt))
    const { entries } = frameSnapshot(frame)
    assert.equal(receipt.registry, lane.name)
    assert.equal(receipt.count, lane.count)
    assert.equal(entries.size, lane.count)
    for (const [name, id] of entries) {
      assert.equal(receipt.getByName(name)?.id, id)
      assert.equal(receipt.getById(id)?.name, name)
    }
    for (const later of catalogLane.slice(index + 1)) assert.equal(f.session[later.getter](), undefined)
    assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
    refused(f, next, { code: 'UNSUPPORTED_REGISTRY', message: /No local registry decoder/ })
    t.diagnostic(ordinal + '/28 exact registries; no reply for ' + next.name + ' and no PLAY')
  })

  test(lane.name + ' refuses missing, swapped, truncated, trailing, unordered and late-socket evidence', { skip: !catalogRoot }, () => {
    const queue = frames(); const frame = queue[ordinal - 1]
    const opts = { ...readEvidence(queue), ...readCatalogEvidence(index) }
    for (const mode of ['missing', 'swapped', 'duplicate-id', 'duplicate-wrapper', 'truncated', 'trailing',
      'out-of-order', 'socket', 'setSocket', 'report']) {
      let f
      f = orderedLab({ ...opts, report (kind, details) {
        if (mode === 'report' && kind === 'forge_registry' && details.name === lane.name) f.client.socket = {}
      } })
      progress(f, queue.slice(0, ordinal - (mode === 'out-of-order' ? 2 : 1)))
      if (mode === 'socket') f.client.socket = {}
      if (mode === 'setSocket') f.client.setSocket = () => {}
      const body = mode === 'missing' ? absentSnapshot(lane.name)
        : mode === 'swapped' || mode === 'duplicate-id' ? swapFirstIds(frame.body, mode === 'duplicate-id')
          : mode === 'truncated' ? frame.body.subarray(0, -1)
            : mode === 'trailing' ? Buffer.concat([frame.body, Buffer.of(0)])
              : frame.body
      refused(f, frame, { body, id: mode === 'duplicate-wrapper' ? 2 : frame.id })
      assert.equal(f.session[lane.getter](), undefined, mode)
    }
  })

  test(lane.name + ' original proof cannot replace its ModList entry or accept a stale detached artifact', { skip: !catalogRoot }, () => {
    const queue = frames()
    const opts = readCatalogEvidence(index)
    const proof = opts[lane.option]
    const unlisted = lab({ [lane.option]: proof })
    unlisted.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([MENU], str), integer(0)]))
    assert.equal(unlisted.sent.length, 0)
    assert.equal(unlisted.failures[0].code, 'UNSUPPORTED_REGISTRY')
    assert.ok(unlisted.failures[0].message.includes('does not advertise ' + lane.name))
    const isolated = lab({
      [lane.option]: proof, localPlayObservers: new Map([['minecraft:brand', () => assert.fail('No PLAY observation')]])
    })
    isolated.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([lane.name], str), integer(0)]))
    assert.deepEqual(isolated.failures, [])
    assert.equal(isolated.sent.length, 1)
    isolated.client.emit('custom_payload', { channel: 'minecraft:brand', data: str('observation-only') })
    assert.equal(isolated.sent.length, 1)
    assert.equal(isolated.failures[0].code, 'UNSUPPORTED_PLAY_CHANNEL')

    // Damage independently captured original data, while retaining a valid
    // incoming registry. Codecs may safely reject before or during replay.
    if (index === 0) proof.cases[0] ^= 1
    else if (index === 1) Object.values(proof.bodies)[0][0] ^= 1
    else Object.values(proof.samples)[0][0] ^= 1
    let attempted
    try {
      attempted = orderedLab({ ...readEvidence(queue), ...opts })
    } catch (err) {
      assert.match(err.message, /Aether|sound|specimen|writer|manifest|case/i)
      return
    }
    progress(attempted, queue.slice(0, ordinal - 1))
    refused(attempted, queue[ordinal - 1], { code: 'UNSUPPORTED_REGISTRY' })
    assert.equal(attempted.session[lane.getter](), undefined)
  })
}
