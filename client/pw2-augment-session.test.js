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
const CHANNEL = 'backpacked:play'
const root = process.env.OMNI_PW2_AUGMENT_SESSION_DIR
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
    ], augment: session.getLocalAugmentRegistry() })
  }
  session = attachFml3(client, { policy: buildPolicy(), inventory, onFailure: e => failures.push(e), report () {}, ...opts })
  const emit = (id, data, channel = 'fml:handshake') =>
    client.emit('login_plugin_request', { messageId: id, channel: 'fml:loginwrapper', data: wrap(channel, data) })
  return { sent, failures, session, emit, client }
}

function capture (name, max) {
  assert.match(name, /^[a-z0-9_-]+\.(tsv|bin)$/)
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

function orderedLab (augmentEvidence) {
  return stockStart(readBlockEvidence(), {
    localSessionCommands: PW2_SESSION_COMMANDS,
    localMobRegistryEvidence: readMobEvidence(),
    localInventoryRegistryEvidence: readInventoryEvidence(),
    localMeleeTypeRegistryEvidence: readMeleeEvidence(),
    localAugmentRegistryEvidence: augmentEvidence
  })
}

test('augment witness is exclusive and never attached to an ordinary client or an existing capability', () => {
  const evidence = { authority: Buffer.from('a'), manifest: Buffer.from('m'), samples: {} }
  for (const properties of [{ socket: {} }, { setSocket () {} }, { version: '1.20.2' }]) {
    assert.throws(() => lab({ localAugmentRegistryEvidence: evidence }, properties), /augment type evidence on an in-memory client/)
  }
  for (const localAugmentRegistryEvidence of [null, {}, { ...evidence, install () {} }]) {
    assert.throws(() => lab({ localAugmentRegistryEvidence }), /Expected exclusive PW2 augment/)
  }
  const policyWithRegistry = buildPolicy({ registries: { [AUGMENT]: 'other' } },
    { registries: { [AUGMENT]: { version: 'other', install () {} } } })
  const policyWithChannel = buildPolicy({ channels: { [CHANNEL]: '1' } },
    { channels: { [CHANNEL]: { version: '1', play () {} } } })
  for (const policy of [policyWithRegistry, policyWithChannel]) {
    assert.throws(() => lab({ policy, localAugmentRegistryEvidence: evidence }), /Expected exclusive PW2 augment/)
  }
  for (const source of ['localPlayObservers', 'localLoginExtensions']) {
    assert.throws(() => lab({ localAugmentRegistryEvidence: evidence, [source]: new Map([[CHANNEL, () => {}]]) }),
      /Expected exclusive PW2 augment/)
  }
  assert.throws(() => lab({ localAugmentRegistryEvidence: evidence }), /thirteen original PW2 augment specimens/)
  assert.equal(lab({}).session.getLocalAugmentRegistry(), undefined)
})

test('stock queue with 13 detached Backpacked proofs proceeds beyond registry nine only in memory',
  { skip: !root }, t => {
    const queue = frames()
    const evidence = readAugmentEvidence()
    const f = orderedLab(evidence)
    const modList = new Reader(f.sent.find(reply => reply.id === 2).body)
    assert.equal(modList.count(), 2)
    modList.list(r => r.string(256))
    assert.ok(modList.list(r => [r.resource(), r.string(256)]).every(([name]) => name !== CHANNEL))
    assert.equal(modList.count(), 0)
    modList.finish()
    // Mutating the caller-owned buffers cannot swap in a different proof.
    evidence.authority.fill(0)
    evidence.manifest.fill(0)
    for (const body of Object.values(evidence.samples)) body.fill(0)
    assert.equal(queue[8].name, AUGMENT)
    assert.equal(queue[9].name, 'minecraft:stat_type')
    for (const frame of queue.slice(0, 10)) {
      const n = f.sent.length
      f.emit(frame.id, frame.body)
      ack(f, frame, n)
      const prior = f.sent.at(-1).typed
      if (frame.ordinal === 1) assert.ok(prior[0], 'command schema installed before reply')
      if (frame.ordinal >= 2 && frame.ordinal <= 7) {
        const count = [5, 18, 17064, 104, 1, 667][frame.ordinal - 2]
        assert.equal(prior[frame.ordinal - 1]?.count, count, frame.name + ' view installed before reply')
      }
      if (frame.name !== AUGMENT) continue
      const view = f.session.getLocalAugmentRegistry()
      assert.ok(Object.isFrozen(view))
      assert.equal(view, f.sent.at(-1).augment, 'install the typed table before acknowledging receipt')
      assert.equal(view.registry, AUGMENT)
      assert.equal(view.count, 13)
      const reader = new Reader(frame.body)
      assert.equal(reader.count(), 3)
      assert.equal(reader.resource(), AUGMENT)
      assert.equal(reader.bool(), true)
      const { entries } = readSnapshot(reader)
      assert.equal(entries.size, 13)
      for (const [name, id] of entries) {
        const row = view.getByName(name)
        assert.ok(Object.isFrozen(row) && row)
        assert.equal(row, view.getById(id))
      }
      t.diagnostic('9/28: validated all 13 detached original augment types before in-memory reply')
    }
    let stopped
    for (const frame of queue.slice(10)) {
      const n = f.sent.length
      f.emit(frame.id, frame.body)
      if (f.failures.length) {
        assert.equal(f.failures.length, 1)
        assert.equal(f.sent.length, n)
        assert.ok(f.failures[0].message.includes(frame.name))
        stopped = frame
        break
      }
      ack(f, frame, n)
    }
    assert.ok(stopped, 'this audit does not implement all full stock registries')
    assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
    t.diagnostic(stopped.ordinal + '/28: stopped at ' + stopped.name + ' without reply, no player or PLAY session')
  })

test('original augment frame is refused without evidence, even after all eight preceding registries',
  { skip: !root }, () => {
    const queue = frames()
    const f = orderedLab(undefined)
    for (const frame of queue.slice(0, 8)) {
      const n = f.sent.length
      f.emit(frame.id, frame.body)
      ack(f, frame, n)
    }
    const frame = queue[8]
    assert.equal(frame.name, AUGMENT)
    const n = f.sent.length
    f.emit(frame.id, frame.body)
    assert.equal(f.sent.length, n)
    assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
    assert.match(f.failures[0].message, /No local registry decoder for backpacked:augment_types/)
    assert.equal(f.session.getLocalAugmentRegistry(), undefined)
  })

test('incomplete, stale or altered stock snapshot and evidence refuse without reply; late socket never receives reply',
  { skip: !root }, () => {
    const frame = frames()[8]
    assert.equal(frame.name, AUGMENT)
    for (const mode of ['missing', 'altered-ids', 'truncated', 'trailing', 'duplicate-id', 'bad-sample',
      'bad-manifest', 'late-socket', 'late-setSocket', 'socket-in-report']) {
      const evidence = readAugmentEvidence()
      if (mode === 'bad-sample') Object.values(evidence.samples)[0][0] ^= 1
      if (mode === 'bad-manifest') evidence.manifest[0] ^= 1
      let f
      f = stockStart(undefined, { localAugmentRegistryEvidence: evidence, report (kind, details) {
        if (mode === 'socket-in-report' && kind === 'forge_registry' && details.name === AUGMENT) f.client.socket = {}
      } })
      if (mode === 'late-socket') f.client.socket = {}
      if (mode === 'late-setSocket') f.client.setSocket = () => {}
      const n = f.sent.length
      let body = frame.body
      if (mode === 'missing') body = Buffer.concat([integer(3), str(AUGMENT), Buffer.of(0)])
      if (mode === 'altered-ids') body = swapFirstIds(body)
      if (mode === 'truncated') body = body.subarray(0, -1)
      if (mode === 'trailing') body = Buffer.concat([body, Buffer.of(0)])
      f.emit(mode === 'duplicate-id' ? 2 : frame.id, body)
      assert.equal(f.failures.length, 1, mode)
      assert.equal(f.sent.length, n, mode)
      assert.equal(f.session.getLocalAugmentRegistry(), undefined, mode)
      f.emit(frame.id + 100, frame.body)
      assert.equal(f.sent.length, n, mode)
    }
    const f = stockStart(undefined, { localAugmentRegistryEvidence: readAugmentEvidence() })
    const n = f.sent.length
    f.emit(frame.id, frame.body)
    ack(f, frame, n)
    f.emit(frame.id + 100, frame.body)
    assert.equal(f.failures[0].code, 'INVALID_FML_SEQUENCE')
    assert.equal(f.sent.length, n + 1)
  })

test('original detached augment proof requires a ModList entry and does not enable the Backpacked PLAY channel',
  { skip: !root }, () => {
    const evidence = readAugmentEvidence()
    const unlisted = lab({ localAugmentRegistryEvidence: evidence })
    unlisted.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([BLOCK], str), integer(0)]))
    assert.equal(unlisted.sent.length, 0)
    assert.equal(unlisted.failures[0].code, 'UNSUPPORTED_REGISTRY')
    assert.match(unlisted.failures[0].message, /does not advertise backpacked:augment_types/)
    const f = stockStart(undefined, { localAugmentRegistryEvidence: evidence })
    const frame = frames()[8]
    const n = f.sent.length
    f.emit(frame.id, frame.body)
    ack(f, frame, n)
    f.client.emit('custom_payload', { channel: CHANNEL, data: Object.values(evidence.samples)[0] })
    assert.equal(f.sent.length, n + 1)
    assert.equal(f.failures[0].code, 'UNSUPPORTED_PLAY_CHANNEL')
  })
