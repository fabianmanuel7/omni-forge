'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { readFileSync, realpathSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { attachFml3 } = require('./fml3')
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
const root = process.env.OMNI_PW2_MELEE_BLOCK_SESSION_DIR
const meleeRoot = process.env.OMNI_PW2_LRT_MELEE_DIR
const blockRoot = process.env.OMNI_PW2_BLOCK_ENTITY_DIR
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
    sent.push({ id: packet.messageId, channel, body, block: session.getLocalBlockEntityRegistry(),
      melee: session.getLocalMeleeTypeRegistry() })
  }
  session = attachFml3(client, { policy: buildPolicy(), inventory, onFailure: e => failures.push(e), report () {}, ...opts })
  const emit = (id, data, channel = 'fml:handshake') =>
    client.emit('login_plugin_request', { messageId: id, channel: 'fml:loginwrapper', data: wrap(channel, data) })
  return { sent, failures, session, emit, client }
}

function capture (name, max, dir = root) {
  assert.match(name, /^[a-z0-9-]+\.(tsv|bin)$/)
  const path = join(dir, name); const info = statSync(path)
  assert.ok(info.isFile() && info.size > 0 && info.size <= max, name)
  const buffer = readFileSync(path)
  assert.equal(buffer.length, info.size)
  return buffer
}

function readMeleeEvidence () {
  assert.equal(realpathSync(meleeRoot), realpathSync(root), 'melee and Forge frames must come from one boot')
  return {
    authority: capture('lrt-melee-authority.tsv', 128, meleeRoot),
    packSync: capture('lrt-pack-sync.bin', 1024 * 1024, meleeRoot)
  }
}

function readBlockEvidence () {
  assert.equal(realpathSync(blockRoot), realpathSync(root), 'block entity proofs and Forge frames must come from one boot')
  return {
    authority: capture('block-entity-type-authority.tsv', 128 * 1024, blockRoot),
    manifest: capture('block-entity-writer-evidence.tsv', 8 * 1024, blockRoot),
    samples: Object.fromEntries(blockCases.map(name => [name, capture(name + '.bin', 256, blockRoot)]))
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

function stockStart (blockEvidence, options = {}, properties) {
  const policy = buildPolicy({ loginOnly: { 'tacz:handshake': '1.0.14', 'tacztweaks:handshake': '2.15' } },
    { loginOnly: { 'tacz:handshake': createPw2TaCzEntityMappingSession, 'tacztweaks:handshake': createPw2TaczTweaksEarlyLogin } })
  const f = lab({ policy, localDatapackBatch: PW2_DATAPACK_BATCH,
    localBlockEntityRegistryEvidence: blockEvidence, ...options }, properties)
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

test('block entity replay cannot use a live client, policy callback, empty proof or incomplete specimen set', () => {
  const make = value => lab({ localBlockEntityRegistryEvidence: value })
  for (const value of [null, {}, { authority: Buffer.from('a'), manifest: Buffer.from('m'), install () {} }]) {
    assert.throws(() => make(value), /Expected exclusive PW2 block entity evidence/)
  }
  const evidence = { authority: Buffer.from('a'), manifest: Buffer.from('m'), samples: {} }
  for (const properties of [{ socket: {} }, { setSocket () {} }, { version: '1.20.2' }]) {
    assert.throws(() => lab({ localBlockEntityRegistryEvidence: evidence }, properties), /in-memory client/)
  }
  const policy = buildPolicy({ registries: { [BLOCK]: 'other' } },
    { registries: { [BLOCK]: { version: 'other', install () {} } } })
  assert.throws(() => lab({ policy, localBlockEntityRegistryEvidence: evidence }), /Expected exclusive/)
  assert.throws(() => make(evidence), /Expected four original/)
  assert.equal(lab({}).session.getLocalBlockEntityRegistry(), undefined)
})

test('same boot block entity registry: install 667 typed IDs and pass four original writers before isolated reply',
  { skip: !root || !blockRoot }, t => {
    const queue = frames()
    const melee = queue[5]; const block = queue[6]
    assert.equal(melee.name, MELEE); assert.equal(block.name, BLOCK)
    const evidence = readBlockEvidence()
    const f = stockStart(evidence)
    // Mutating the caller's Buffer storage after attach must not change the copied proof.
    evidence.authority.fill(0); evidence.manifest.fill(0); evidence.samples[blockCases[0]].fill(0)
    const n = f.sent.length
    f.emit(block.id, block.body)
    ack(f, block, n)
    const view = f.session.getLocalBlockEntityRegistry()
    assert.ok(view && Object.isFrozen(view))
    assert.equal(view.registry, BLOCK); assert.equal(view.count, 667)
    assert.equal(view, f.sent.at(-1).block, 'typed evidence installed before isolated reply')
    for (const name of ['minecraft:chest', 'create:item_vault']) {
      const row = view.getByName(name)
      assert.ok(row, name); assert.equal(view.getById(row.id), row)
    }
    assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
    t.diagnostic('Separate block entity replay only; not equivalent to an ordered login or complete chunk support')
  })

test('same boot original queue: item and potion proofs pass, unsupported melee frame stops without a reply',
  { skip: !root }, t => {
    const queue = frames()
    const f = stockStart(blockRoot ? readBlockEvidence() : undefined, { localSessionCommands: PW2_SESSION_COMMANDS,
      localMobRegistryEvidence: readMobEvidence(), localInventoryRegistryEvidence: readInventoryEvidence() })
    for (const frame of queue.slice(0, 5)) {
      const n = f.sent.length
      f.emit(frame.id, frame.body)
      ack(f, frame, n)
    }
    const melee = queue[5]; const block = queue[6]
    assert.equal(melee.name, MELEE); assert.equal(block.name, BLOCK)
    const n = f.sent.length
    f.emit(melee.id, melee.body)
    assert.equal(f.sent.length, n)
    assert.equal(f.failures.length, 1)
    assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
    assert.match(f.failures[0].message, /No local registry decoder for lrtactical:melee_type/)
    f.emit(block.id, block.body)
    assert.equal(f.sent.length, n)
    assert.equal(f.session.getLocalBlockEntityRegistry(), undefined)
    assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
    t.diagnostic('Original ordered queue stopped at 6/28 without the optional melee witness')
  })

test('same boot block entity registry: reject missing, truncated, duplicate, trailing, swapped IDs, wrong proof or late socket',
  { skip: !root || !blockRoot }, () => {
    const frame = frames()[6]
    assert.equal(frame.name, BLOCK)
    for (const mode of ['missing', 'truncated', 'duplicate-id', 'trailing', 'swapped-ids', 'wrong-specimen',
      'unconfigured', 'late-socket', 'late-setSocket', 'socket-in-report']) {
      const evidence = mode === 'unconfigured' ? undefined : readBlockEvidence()
      if (mode === 'wrong-specimen') evidence.samples[blockCases[1]] = evidence.samples[blockCases[3]]
      let f
      f = stockStart(evidence, { report (event) {
        if (mode === 'socket-in-report' && event === 'forge_registry') f.client.socket = {}
      } })
      if (mode === 'late-socket') f.client.socket = {}
      if (mode === 'late-setSocket') f.client.setSocket = () => {}
      const n = f.sent.length
      const body = mode === 'missing' ? Buffer.concat([integer(3), str(BLOCK), integer(0)])
        : mode === 'truncated' ? frame.body.subarray(0, -1)
          : mode === 'trailing' ? Buffer.concat([frame.body, integer(0)])
            : mode === 'swapped-ids' ? swapFirstIds(frame.body) : frame.body
      f.emit(mode === 'duplicate-id' ? 2 : frame.id, body)
      assert.equal(f.failures.length, 1, mode)
      assert.equal(f.sent.length, n, mode)
      assert.equal(f.session.getLocalBlockEntityRegistry(), undefined, mode)
      f.emit(frame.id + 100, frame.body)
      assert.equal(f.sent.length, n, mode)
    }
    const repeated = stockStart(readBlockEvidence())
    const n = repeated.sent.length
    repeated.emit(frame.id, frame.body)
    ack(repeated, frame, n)
    repeated.emit(frame.id + 100, frame.body)
    assert.equal(repeated.failures.length, 1)
    assert.equal(repeated.failures[0].code, 'INVALID_FML_SEQUENCE')
    assert.equal(repeated.sent.length, n + 1)
  })

test('supplied block proof does not allow an unadvertised registry', { skip: !root || !blockRoot }, () => {
  const f = lab({ localBlockEntityRegistryEvidence: readBlockEvidence() })
  const noBlockInModList = Buffer.concat([integer(1), integer(0), integer(0), list([MELEE], str), integer(0)])
  f.emit(0, noBlockInModList)
  assert.equal(f.sent.length, 0)
  assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.match(f.failures[0].message, /does not advertise minecraft:block_entity_type/)
})

test('melee type proof is an exclusive in-memory option, never a network handler or policy callback', () => {
  const evidence = { authority: Buffer.from('a'), packSync: Buffer.from('b') }
  const make = (value, properties, policy) => lab({ localMeleeTypeRegistryEvidence: value,
    ...(policy ? { policy } : {}) }, properties)
  for (const value of [null, {}, { authority: Buffer.from('a'), install () {} }]) {
    assert.throws(() => make(value), /Expected exclusive PW2 melee type evidence/)
  }
  for (const props of [{ socket: {} }, { setSocket () {} }, { version: '1.20.2' }]) {
    assert.throws(() => make(evidence, props), /in-memory client/)
  }
  const policy = buildPolicy({ registries: { [MELEE]: 'other' } },
    { registries: { [MELEE]: { version: 'other', install () {} } } })
  assert.throws(() => make(evidence, {}, policy), /Expected exclusive/)
  const channel = 'lrtactical:network'
  const channelPolicy = buildPolicy({ channels: { [channel]: '0.3.0' } },
    { channels: { [channel]: { version: '0.3.0', play () {} } } })
  assert.throws(() => make(evidence, {}, channelPolicy), /Expected exclusive/)
  assert.throws(() => make({ ...evidence, packSync: Buffer.alloc(0) }), /Missing or oversized original/)
  assert.equal(lab({}).session.getLocalMeleeTypeRegistry(), undefined)
})

test(blockRoot
  ? 'same boot original queue: detached melee type and block entity proofs pass before in-memory replies'
  : 'same boot original queue: detached melee type proof passes and stops at block entities',
  { skip: !root || !meleeRoot }, t => {
    const queue = frames()
    const evidence = readMeleeEvidence()
    const f = stockStart(blockRoot ? readBlockEvidence() : undefined, { localSessionCommands: PW2_SESSION_COMMANDS,
      localMobRegistryEvidence: readMobEvidence(), localInventoryRegistryEvidence: readInventoryEvidence(),
      localMeleeTypeRegistryEvidence: evidence })
    const response = new Reader(f.sent.find(entry => entry.id === 2).body)
    assert.equal(response.count(), 2)
    response.list(r => r.string(256))
    const channels = response.list(r => [r.resource(), r.string(256)])
    assert.ok(channels.every(([name]) => name !== 'lrtactical:network'))
    assert.equal(response.count(), 0)
    response.finish()
    // The caller cannot replace the writer witness after attach.
    evidence.authority.fill(0); evidence.packSync.fill(0)
    assert.equal(queue[5].name, MELEE)
    assert.equal(queue[6].name, BLOCK)
    assert.equal(queue[7].name, 'forge:display_contexts')
    const end = blockRoot ? 8 : 6
    for (const frame of queue.slice(0, end)) {
      const n = f.sent.length
      f.emit(frame.id, frame.body)
      ack(f, frame, n)
      if (frame.name === MELEE) {
        const view = f.session.getLocalMeleeTypeRegistry()
        assert.ok(Object.isFrozen(view))
        assert.equal(view, f.sent.at(-1).melee)
        assert.equal(view.registry, MELEE); assert.equal(view.count, 1)
        const type = view.getByName('lrtactical:normal')
        assert.ok(type)
        assert.equal(view.getById(type.id), type)
        t.diagnostic('6/28: detached stock asset type verified before in-memory reply')
      } else if (frame.name === BLOCK) {
        const view = f.session.getLocalBlockEntityRegistry()
        assert.ok(Object.isFrozen(view))
        assert.equal(view, f.sent.at(-1).block)
        assert.equal(view.registry, BLOCK); assert.equal(view.count, 667)
        t.diagnostic('7/28: original block entity type table and writer specimens verified before in-memory reply')
      }
    }
    const stop = queue[end]
    assert.equal(stop.name, blockRoot ? 'backpacked:augment_types' : BLOCK)
    const n = f.sent.length
    f.emit(stop.id, stop.body)
    assert.equal(f.sent.length, n)
    assert.equal(f.failures.length, 1)
    assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
    assert.equal(f.failures[0].message, 'No local registry decoder for ' + stop.name)
    assert.throws(() => f.session.validatePlayStart({}), /Missing registry snapshots/)
    t.diagnostic(stop.ordinal + '/28: stopped at ' + stop.name + ' without reply; not an actual player connection')
  })

test('same boot melee registry refuses invalid ID, missing snapshot, bad original witness or late socket',
  { skip: !root || !meleeRoot }, () => {
    const frame = frames()[5]
    assert.equal(frame.name, MELEE)
    for (const mode of ['new-id', 'missing', 'duplicate-id', 'trailing', 'bad-pack', 'bad-authority', 'late-socket']) {
      const ev = readMeleeEvidence()
      if (mode === 'bad-authority') ev.authority[0] ^= 1
      if (mode === 'bad-pack') ev.packSync[ev.packSync.length - 1] ^= 1
      const f = stockStart(undefined, { localMeleeTypeRegistryEvidence: ev })
      const n = f.sent.length
      if (mode === 'late-socket') f.client.socket = {}
      let data = frame.body
      if (mode === 'missing') data = Buffer.concat([integer(3), str(MELEE), integer(0)])
      if (mode === 'trailing') data = Buffer.concat([data, integer(0)])
      if (mode === 'new-id') {
        const r = new Reader(data)
        r.count(); r.resource(); assert.equal(r.bool(), true); assert.equal(r.count(), 1); r.resource()
        const start = r.pos; const oldId = r.count(0x7fffffff)
        const newId = oldId ^ 1
        data = Buffer.concat([data.subarray(0, start), integer(newId), data.subarray(r.pos)])
      }
      f.emit(mode === 'duplicate-id' ? 2 : frame.id, data)
      assert.equal(f.failures.length, 1, mode)
      assert.equal(f.sent.length, n, mode)
      assert.equal(f.session.getLocalMeleeTypeRegistry(), undefined, mode)
      f.emit(frame.id + 100, frame.body)
      assert.equal(f.sent.length, n, mode)
    }
    const ev = readMeleeEvidence()
    for (const snapshot of [Buffer.of(0), Buffer.of(1, 1, ...str('minecraft:chest'), 1, 0, 0, 0)]) {
      const insufficient = stockStart(undefined, { localMeleeTypeRegistryEvidence: ev })
      const n = insufficient.sent.length
      insufficient.emit(frame.id + 1, Buffer.concat([integer(3), str(BLOCK), snapshot]))
      assert.equal(insufficient.failures[0].code, 'UNSUPPORTED_REGISTRY')
      assert.equal(insufficient.sent.length, n)
    }
    const f = stockStart(undefined, { localMeleeTypeRegistryEvidence: ev })
    const n = f.sent.length
    f.emit(frame.id, frame.body)
    ack(f, frame, n)
    f.client.emit('custom_payload', { channel: 'lrtactical:network', data: ev.packSync })
    assert.equal(f.sent.length, n + 1)
    assert.equal(f.failures[0].code, 'UNSUPPORTED_PLAY_CHANNEL')
  })
