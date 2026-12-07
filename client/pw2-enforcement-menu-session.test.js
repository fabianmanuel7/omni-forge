'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { attachFml3, readSnapshot } = require('./fml3')
const { Reader, integer, list, str, wrap } = require('./codecs')
const { buildPolicy } = require('./policy')
const { PW2_SESSION_COMMANDS } = require('./addons/pw2-session-commands')
const { PW2_DATAPACK_BATCH } = require('./addons/pw2-datapack-batch')
const { createPw2TaCzEntityMappingSession } = require('./addons/pw2-tacz-entity-sync')
const { createPw2TaczTweaksEarlyLogin } = require('./addons/pw2-tacz-tweaks')
const { inventory: stock } = require('../evidence/prehistoric-world-2-9.3.0.json')

const BLOCK = 'minecraft:block_entity_type'
const MELEE = 'lrtactical:melee_type'
const MOA = 'aether:moa_type'
const PROFESSION = 'minecraft:villager_profession'
const AUGMENT = 'backpacked:augment_types'
const ENFORCEMENT = 'twilightforest:enforcement'
const MENU = 'minecraft:menu'
const root = process.env.OMNI_PW2_TWILIGHT_MENU_SESSION_DIR
const blockCases = [
  'block-entity-chest-data', 'block-entity-chest-chunk',
  'block-entity-vault-data', 'block-entity-vault-chunk'
]
const potionCases = ['vanilla', 'modded', 'empty']
const inventoryCases = ['content', 'empty', 'cursor', 'modded', 'damaged', 'basket', 'shulker',
  ...potionCases.map(label => 'potion-' + label)]
const inventory = { channels: new Map(stock.channels.map(([name, version]) => [name, { version }])) }

function lab (opts, properties = {}) {
  const sent = []; const failures = []
  const client = Object.assign(new EventEmitter(), { version: '1.20.1' }, properties)
  let session
  client.write = (event, packet) => {
    assert.equal(event, 'login_plugin_response')
    const reader = new Reader(packet.data)
    const channel = reader.resource(); const body = reader.bytes()
    reader.finish()
    sent.push({ id: packet.messageId, channel, body, typed: [
      session.getLocalCommandSchema(),
      session.getLocalMobRegistry(MOA),
      session.getLocalMobRegistry(PROFESSION),
      session.getLocalInventoryRegistry('minecraft:item'),
      session.getLocalInventoryRegistry('minecraft:potion'),
      session.getLocalMeleeTypeRegistry(),
      session.getLocalBlockEntityRegistry()
    ], augment: session.getLocalAugmentRegistry(),
    enforcement: session.getLocalEnforcementRegistry(), menu: session.getLocalMenuRegistry() })
  }
  session = attachFml3(client, { policy: buildPolicy(), inventory, onFailure: e => failures.push(e), report () {}, ...opts })
  const emit = (id, data, channel = 'fml:handshake') =>
    client.emit('login_plugin_request', { messageId: id, channel: 'fml:loginwrapper', data: wrap(channel, data) })
  return { sent, failures, session, emit, client }
}

function capture (name, max) {
  assert.match(name, /^[a-z0-9_-]+\.(tsv|bin|nbt)$/)
  const path = join(root, name); const info = statSync(path)
  assert.ok(info.isFile() && info.size > 0 && info.size <= max, name)
  const buffer = readFileSync(path)
  assert.equal(buffer.length, info.size)
  return buffer
}

function readMeleeEvidence () {
  return {
    authority: capture('lrt-melee-authority.tsv', 128),
    packSync: capture('lrt-pack-sync.bin', 1024 * 1024)
  }
}

function readBlockEvidence () {
  return {
    authority: capture('block-entity-type-authority.tsv', 128 * 1024),
    manifest: capture('block-entity-writer-evidence.tsv', 8 * 1024),
    samples: Object.fromEntries(blockCases.map(name => [name, capture(name + '.bin', 256)]))
  }
}

function readMobEvidence () {
  const types = capture('moa-types.tsv', 4096)
  const samples = types.toString('ascii').trimEnd().split('\n').slice(1).map(line => {
    const [name, id,,,,,,, file] = line.split('\t')
    assert.equal(file, 'moa-type-' + Number(id) + '.bin')
    return { name, body: capture(file, 64) }
  })
  const rows = capture('villager-data.tsv', 8192).toString('ascii').trimEnd().split('\n')
  assert.equal(rows.shift(), 'case\tfile\ttype\ttypeId\tprofession\tprofessionId\tlevel')
  return {
    [MOA]: { types, samples },
    [PROFESSION]: {
      types: capture('villager-types.tsv', 4096),
      professions: capture('villager-professions.tsv', 8192),
      samples: rows.map(line => {
        const [, file, type, , name, id, level] = line.split('\t')
        assert.equal(file, 'villager-data-' + Number(id) + '.bin')
        return { name, type, level: Number(level), body: capture(file, 15) }
      })
    }
  }
}

function readInventoryEvidence () {
  const packets = Object.fromEntries(inventoryCases.map(label => {
    const file = 'stock-inventory-' + label + '.bin'
    return [file, capture(file, 65536)]
  }))
  return {
    item: { authority: capture('item-authority.tsv', 1048576), manifest: capture('stock-inventory.tsv', 65536), packets },
    potion: { authority: capture('potion-authority.tsv', 65536),
      samples: Object.fromEntries(potionCases.map(label => [label, packets['stock-inventory-potion-' + label + '.bin']])) }
  }
}

function stockStart (blockEvidence, options = {}) {
  const policy = buildPolicy({ loginOnly: { 'tacz:handshake': '1.0.14', 'tacztweaks:handshake': '2.15' } },
    { loginOnly: { 'tacz:handshake': createPw2TaCzEntityMappingSession, 'tacztweaks:handshake': createPw2TaczTweaksEarlyLogin } })
  const f = lab({ policy, localDatapackBatch: PW2_DATAPACK_BATCH,
    localBlockEntityRegistryEvidence: blockEvidence, ...options })
  f.emit(0, capture('early-tacz.bin', 400), 'tacz:handshake')
  f.emit(1, capture('early-tacz-tweaks.bin', 443), 'tacztweaks:handshake')
  f.emit(2, capture('early-fml-modlist.bin', 65536))
  assert.deepEqual(f.failures, [])
  return f
}

function frames () {
  const rows = capture('requirements.tsv', 65536).toString('ascii').trimEnd().split('\n')
    .map(r => r.split('\t')).filter(r => r[0] === 'registry-frame')
  assert.equal(rows.length, 28)
  assert.equal(new Set(rows.map(([, name]) => name)).size, rows.length)
  return rows.map(([, name, bytes], i) => {
    const body = capture('forge-registry-' + (i + 1) + '.bin', 1048576)
    assert.equal(body.length, Number(bytes))
    const r = new Reader(body)
    assert.equal(r.count(), 3); assert.equal(r.resource(), name)
    return { ordinal: i + 1, id: i + 3, body, name }
  })
}

function ack (f, frame, before) {
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, before + 1)
  const { id, channel, body } = f.sent.at(-1)
  assert.deepEqual([id, channel, body], [frame.id, 'fml:handshake', integer(99)])
}

function swapFirstIds (body) {
  const r = new Reader(body); r.count(); r.resource(); assert.equal(r.bool(), true); r.count(50000)
  r.resource(); const startA = r.pos; r.count(0x7fffffff); const endA = r.pos
  r.resource(); const startB = r.pos; r.count(0x7fffffff); const endB = r.pos
  assert.notDeepEqual(body.subarray(startA, endA), body.subarray(startB, endB))
  return Buffer.concat([body.subarray(0, startA), body.subarray(startB, endB),
    body.subarray(endA, startB), body.subarray(startA, endA), body.subarray(endB)])
}

function readAugmentEvidence () {
  const { PW2_AUGMENT_SPECIMENS, PW2_AUGMENT_MAX_BODY } = require('./pw2-backpacked-augment')
  return {
    authority: capture('augment-authority.tsv', 2048),
    manifest: capture('augment-samples.tsv', 4096),
    samples: Object.fromEntries(PW2_AUGMENT_SPECIMENS.map(name => [name, capture(name + '.bin', PW2_AUGMENT_MAX_BODY)]))
  }
}

function orderedLab (options) {
  return stockStart(readBlockEvidence(), {
    localSessionCommands: PW2_SESSION_COMMANDS,
    localMobRegistryEvidence: readMobEvidence(),
    localInventoryRegistryEvidence: readInventoryEvidence(),
    localMeleeTypeRegistryEvidence: readMeleeEvidence(),
    localAugmentRegistryEvidence: readAugmentEvidence(),
    ...options
  })
}

function enforcementEvidence () {
  return {
    authority: capture('tf-enforcement-authority.tsv', 256),
    restrictions: capture('tf-enforcement-restrictions.tsv', 2048),
    nbt: capture('twilight-registries.nbt', 64 * 1024)
  }
}

function menuEvidence () {
  return {
    authority: capture('menu-types-authority.tsv', 16 * 1024),
    manifest: capture('menu-types-samples.tsv', 64 * 1024),
    bodies: capture('menu-types-bodies.bin', 64 * 1024)
  }
}

const catalogs = [
  { registry: ENFORCEMENT, index: 10, key: 'localEnforcementRegistryEvidence',
    view: 'getLocalEnforcementRegistry', read: enforcementEvidence, count: 5 },
  { registry: MENU, index: 11, key: 'localMenuRegistryEvidence',
    view: 'getLocalMenuRegistry', read: menuEvidence, count: 257 }
]

function assertNativeView (view, frame, count) {
  assert.ok(Object.isFrozen(view))
  assert.equal(view.registry, frame.name)
  assert.equal(view.count, count)
  const r = new Reader(frame.body)
  assert.equal(r.count(), 3)
  assert.equal(r.resource(), frame.name)
  assert.equal(r.bool(), true)
  const { entries } = readSnapshot(r)
  assert.equal(entries.size, count)
  for (const [name, id] of entries) {
    const row = view.getByName(name)
    assert.ok(row && Object.isFrozen(row))
    assert.equal(row, view.getById(id))
  }
}

test('new catalog evidence is opt-in, exact-shape, and exclusive to a socketless client', () => {
  for (const { registry, key, view, index } of catalogs) {
    const evidence = index === 10 ? { authority: Buffer.of(0), restrictions: Buffer.of(0), nbt: Buffer.of(0) }
      : { authority: Buffer.of(0), manifest: Buffer.of(0), bodies: Buffer.of(0) }
    for (const properties of [{ socket: {} }, { setSocket () {} }, { version: '1.20.2' }]) {
      assert.throws(() => lab({ [key]: evidence }, properties), /exclusive PW2 .* evidence on an in-memory client/)
    }
    for (const bad of [null, {}, { ...evidence, [Symbol('unexpected')]: true }, { ...evidence, get authority () { throw new Error('not called') } }]) {
      assert.throws(() => lab({ [key]: bad }), /exclusive PW2 .* evidence on an in-memory client/)
    }
    const policy = buildPolicy({ registries: { [registry]: 'other' } },
      { registries: { [registry]: { version: 'other', install () {} } } })
    assert.throws(() => lab({ policy, [key]: evidence }), /exclusive PW2 .* evidence on an in-memory client/)
    assert.equal(lab({}).session[view](), undefined)
  }
})

test('original ordered queue passes 12 of 28 registries before refusing AE2 without reply', { skip: !root }, t => {
  const queue = frames()
  const options = Object.fromEntries(catalogs.map(({ key, read }) => [key, read()]))
  const f = orderedLab(options)
  const baseline = stockStart(undefined)
  assert.deepEqual(f.sent.find(reply => reply.id === 2).body, baseline.sent.find(reply => reply.id === 2).body,
    'negotiate exactly the existing ModList without advertising capabilities for the catalog proofs')
  // Callers cannot substitute a different witness after attaching the offline replay.
  for (const evidence of Object.values(options)) for (const body of Object.values(evidence)) body.fill(0)
  assert.deepEqual(queue.slice(9, 13).map(frame => frame.name), ['minecraft:stat_type', ENFORCEMENT, MENU, 'ae2:keytypes'])
  for (const frame of queue.slice(0, 12)) {
    const n = f.sent.length
    f.emit(frame.id, frame.body)
    ack(f, frame, n)
    const receipt = f.sent.at(-1)
    if (frame.ordinal === 1) assert.ok(receipt.typed[0], 'command schema installed before reply')
    if (frame.ordinal >= 2 && frame.ordinal <= 7) {
      assert.equal(receipt.typed[frame.ordinal - 1]?.count, [5, 18, 17064, 104, 1, 667][frame.ordinal - 2])
    }
    if (frame.name === AUGMENT) assertNativeView(receipt.augment, frame, 13)
    if (frame.name === ENFORCEMENT) {
      const view = f.session.getLocalEnforcementRegistry()
      assert.equal(view, receipt.enforcement)
      assertNativeView(view, frame, 5)
      assert.equal(view.restrictionCount, 9)
      assert.equal(view.getRestriction('twilightforest:fire_swamp')?.type, view.getByName('twilightforest:fire'))
      t.diagnostic('11/28: checked five Twilight enforcement types and nine native restriction references')
    }
    if (frame.name === MENU) {
      const view = f.session.getLocalMenuRegistry()
      assert.equal(view, receipt.menu)
      assertNativeView(view, frame, 257)
      assert.ok(view.getByName('minecraft:generic_9x1'))
      assert.ok(view.getByName('twilightforest:uncrafting'))
      t.diagnostic('12/28: checked all 257 detached vanilla OpenScreen writers')
    }
  }
  const stopped = queue[12]
  const n = f.sent.length
  f.emit(stopped.id, stopped.body)
  assert.equal(f.sent.length, n)
  assert.equal(f.failures.length, 1)
  assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.match(f.failures[0].message, /No local registry decoder for ae2:keytypes/)
  assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
  t.diagnostic('13/28: stopped at ae2:keytypes without reply, no player or PLAY session')
})

for (const { registry, index, key, view, read } of catalogs) {
  test(registry + ' requires its own typed witness, even for a missing or vanilla-only snapshot',
    { skip: !root }, () => {
      const queue = frames()
      const frame = queue[index]
      const other = catalogs[index === 10 ? 1 : 0]
      assert.equal(frame.name, registry)
      for (const body of [frame.body, Buffer.concat([integer(3), str(registry), Buffer.of(0)]),
        Buffer.concat([integer(3), str(registry), Buffer.of(1), integer(1), str('minecraft:generic_9x1'), integer(0), integer(0), integer(0), integer(0)])]) {
        const f = stockStart(undefined, { localAugmentRegistryEvidence: readAugmentEvidence(), [other.key]: other.read() })
        const n = f.sent.length
        f.emit(frame.id, body)
        assert.equal(f.sent.length, n)
        assert.equal(f.failures.length, 1)
        assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
        assert.equal(f.session[view](), undefined)
      }
    })

  test(registry + ' refuses unknown IDs, malformed snapshots, duplicate IDs, and late sockets without reply',
    { skip: !root }, () => {
      const frame = frames()[index]
      assert.equal(frame.name, registry)
      for (const mode of ['missing', 'swapped', 'truncated', 'trailing', 'duplicate-wrapper',
        'late-socket', 'late-method', 'socket-in-report']) {
        let f
        f = stockStart(undefined, { [key]: read(), report (kind, details) {
          if (mode === 'socket-in-report' && kind === 'forge_registry' && details.name === registry) f.client.socket = {}
        } })
        if (mode === 'late-socket') f.client.socket = {}
        if (mode === 'late-method') f.client.setSocket = () => {}
        const n = f.sent.length
        const body = mode === 'missing' ? Buffer.concat([integer(3), str(registry), Buffer.of(0)])
          : mode === 'swapped' ? swapFirstIds(frame.body)
            : mode === 'truncated' ? frame.body.subarray(0, -1)
              : mode === 'trailing' ? Buffer.concat([frame.body, Buffer.of(0)])
                : frame.body
        f.emit(mode === 'duplicate-wrapper' ? 2 : frame.id, body)
        assert.equal(f.failures.length, 1, mode)
        assert.equal(f.sent.length, n, mode)
        assert.equal(f.session[view](), undefined, mode)
        f.emit(frame.id + 100, frame.body)
        assert.equal(f.sent.length, n, mode)
      }
      const repeated = stockStart(undefined, { [key]: read() })
      const n = repeated.sent.length
      repeated.emit(frame.id, frame.body)
      ack(repeated, frame, n)
      repeated.emit(frame.id + 100, frame.body)
      assert.equal(repeated.sent.length, n + 1)
      assert.equal(repeated.failures[0].code, 'INVALID_FML_SEQUENCE')
    })

  test(registry + ' requires its ModList entry and never activates a PLAY handler',
    { skip: !root }, () => {
      const unlisted = lab({ [key]: read() })
      unlisted.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([AUGMENT], str), integer(0)]))
      assert.equal(unlisted.sent.length, 0)
      assert.equal(unlisted.failures[0].code, 'UNSUPPORTED_REGISTRY')
      assert.ok(unlisted.failures[0].message.includes('does not advertise ' + registry))

      const f = stockStart(undefined, { [key]: read(),
        localPlayObservers: new Map([['minecraft:brand', () => assert.fail('no PLAY observers may be called')]]) })
      const frame = frames()[index]
      const n = f.sent.length
      f.emit(frame.id, frame.body)
      ack(f, frame, n)
      f.client.emit('custom_payload', { channel: 'minecraft:brand', data: str('observation-only') })
      assert.equal(f.sent.length, n + 1)
      assert.equal(f.failures[0].code, 'UNSUPPORTED_PLAY_CHANNEL')
    })
}

test('changed native menu body and native Twilight references cannot produce an acknowledgment',
  { skip: !root }, () => {
    const enforce = enforcementEvidence()
    enforce.restrictions[0] ^= 1
    assert.throws(() => stockStart(undefined, { localEnforcementRegistryEvidence: enforce }))
    const menu = menuEvidence()
    menu.bodies[0] ^= 1
    const f = stockStart(undefined, { localMenuRegistryEvidence: menu })
    const frame = frames()[11]
    const n = f.sent.length
    f.emit(frame.id, frame.body)
    assert.equal(f.sent.length, n)
    assert.equal(f.session.getLocalMenuRegistry(), undefined)
    assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
  })
