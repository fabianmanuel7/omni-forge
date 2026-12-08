'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { attachFml3, parseModList } = require('./fml3')
const { normalize } = require('./session')
const { installPw2LiveMoaTypes } = require('./addons/pw2-moa-types')
const { installPw2LiveVillagerProfessions } = require('./addons/pw2-villager-data')
const { Reader, integer, list, str, wrap } = require('./codecs')
const { buildPolicy } = require('./policy')
const { PW2_SESSION_COMMANDS } = require('./addons/pw2-session-commands')
const { PW2_DATAPACK_BATCH } = require('./addons/pw2-datapack-batch')
const { createPw2TaCzEntityMappingSession } = require('./addons/pw2-tacz-entity-sync')
const { createPw2TaczTweaksEarlyLogin } = require('./addons/pw2-tacz-tweaks')
const { inventory: stock } = require('../evidence/prehistoric-world-2-9.3.0.json')
const { datapackRegistries: allDatapacks } = require('../evidence/fixtures/pw2-stock-login-requirements.json')
const MOA = 'aether:moa_type'; const PROF = 'minecraft:villager_profession'
const ITEMS = 'minecraft:item'; const POTIONS = 'minecraft:potion'
const keys = [MOA, PROF]
const inventoryKeys = [ITEMS, POTIONS]
const channels = stock.channels.map(([name, version, required]) => ({ name, version, required }))
const inventory = { channels: new Map(channels.map(row => [row.name, row])) }

function lab (opts, props = {}) {
  const sent = []; const failures = []
  const c = Object.assign(new EventEmitter(), { version: '1.20.1' }, props)
  let session
  c.write = (event, packet) => {
    assert.equal(event, 'login_plugin_response')
    const outer = new Reader(packet.data); const channel = outer.resource(); const payload = outer.bytes()
    outer.finish()
    sent.push({ id: packet.messageId, channel, payload, views: keys.map(k => session.getLocalMobRegistry(k)),
      inventory: inventoryKeys.map(k => session.getLocalInventoryRegistry(k)) })
  }
  session = attachFml3(c, { policy: buildPolicy(), inventory, onFailure: e => failures.push(e), report () {}, ...opts })
  const emit = (messageId, data, channel = 'fml:handshake') =>
    c.emit('login_plugin_request', { messageId, channel: 'fml:loginwrapper', data: wrap(channel, data) })
  return { sent, failures, session, emit, client: c }
}

test('no live client, policy overlap, extensible callback or empty native proof accepted', () => {
  for (const invalid of [null, {}, { arbitrary () {} }, { [MOA]: { install () {} } }, { [PROF]: { samples: [] } }]) {
    assert.throws(() => lab({ localMobRegistryEvidence: invalid }), /Expected exclusive|original PW2 mob/)
  }
  const incomplete = { [MOA]: null }
  for (const props of [{ version: '1.20.2' }, { socket: {} }, { setSocket () {} }]) {
    assert.throws(() => lab({ localMobRegistryEvidence: incomplete }, props), /in-memory client/)
  }
  const policy = buildPolicy({ registries: { [MOA]: 'other' } }, { registries: { [MOA]: { version: 'other', install () {} } } })
  assert.throws(() => lab({ localMobRegistryEvidence: incomplete, policy }), /exclusive/)
  const f = lab({})
  // Deliberately synthetic empty frame: normal adapter must not reply to it.
  f.emit(0, Buffer.concat([integer(1), integer(0), integer(0), list([MOA], str), integer(0)]))
  f.emit(1, Buffer.concat([integer(3), str(MOA), integer(1), Buffer.alloc(4)]))
  assert.equal(f.sent.length, 1)
  assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.equal(f.session.getLocalMobRegistry(MOA), undefined)
})

test('isolated live profession RegistryData publishes a typed view before ACK, with no PLAY claim', () => {
  assert.throws(() => normalize({ pw2LiveVillagerProfessions: true }), { code: 'INVALID_PW2_VILLAGER_MODE' })
  assert.throws(() => normalize({ pw2LiveItems: true }), { code: 'INVALID_PW2_ITEM_MODE' })
  assert.throws(() => normalize({ pw2LivePotions: true }), { code: 'INVALID_PW2_POTION_MODE' })
  const props = { omniLoopbackDiagnostic: true, setSocket () {} }
  const opts = { liveSessionCommands: PW2_SESSION_COMMANDS, liveMoaInstaller: installPw2LiveMoaTypes,
    localDatapackBatch: PW2_DATAPACK_BATCH, liveVillagerProfessionInstaller: installPw2LiveVillagerProfessions }
  const badPolicy = buildPolicy({ registries: { [PROF]: 'other' } },
    { registries: { [PROF]: { version: 'other', install () {} } } })
  for (const bad of [{ liveVillagerProfessionInstaller: () => {} }, { liveMoaInstaller: undefined },
    { policy: badPolicy }]) assert.throws(() => lab({ ...opts, ...bad }, props), /exclusive.*villager/)
  assert.throws(() => lab(opts, { ...props, omniLoopbackDiagnostic: false }), /exclusive.*command/)
  const catalog = ['none', 'armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman', 'fletcher',
    'leatherworker', 'librarian', 'mason', 'nitwit', 'shepherd', 'toolsmith', 'weaponsmith'
  ].map(n => 'minecraft:' + n).concat('ae2:fluix_researcher', 'betterarcheology:archeologist', 'wan_ancient_beasts:paleontologist')
  const declaration = keys => Buffer.concat([integer(1), integer(0), integer(0), list(keys, str), list(allDatapacks, str)])
  const prefix = Buffer.concat([integer(3), str(PROF)])
  const frame = keys => Buffer.concat([prefix, integer(1), list(keys.map((key, i) => [key, 123 + i]),
    ([name, id]) => Buffer.concat([str(name), integer(id)])), Buffer.alloc(3)])
  const keys = ['minecraft:command_argument_type', MOA, PROF]
  const f = lab(opts, props)
  f.emit(0, declaration(keys))
  f.emit(1, frame(catalog))
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 2)
  assert.deepEqual(f.sent[1].payload, integer(99))
  const view = f.session.getLocalMobRegistry(PROF)
  assert.equal(view, f.sent[1].views[1])
  assert.deepEqual(view?.getProfessionById(138), { name: 'ae2:fluix_researcher', id: 138 })
  assert.throws(() => f.session.validatePlayStart({}), { code: 'INVALID_FML_SEQUENCE' })
  for (const broken of [Buffer.concat([prefix, integer(0)]), frame(catalog.slice(1)),
    frame([...catalog.slice(1), 'unknown:profession'])]) {
    const brokenPeer = lab(opts, props)
    brokenPeer.emit(0, declaration(keys))
    brokenPeer.emit(1, broken)
    assert.equal(brokenPeer.sent.length, 1)
    assert.equal(brokenPeer.failures[0].code, 'UNSUPPORTED_REGISTRY')
    assert.equal(brokenPeer.session.getLocalMobRegistry(PROF), undefined)
  }
  const incomplete = lab(opts, props)
  incomplete.emit(0, declaration(keys.slice(0, -1)))
  assert.equal(incomplete.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.equal(incomplete.sent.length, 0)
})

const root = process.env.OMNI_PW2_MOB_SESSION_INTEGRATION_DIR
function capture (name, max, dir = root) {
  assert.match(name, /^[a-z0-9-]+\.(tsv|bin)$/)
  const path = join(dir, name)
  const stat = statSync(path)
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
  const data = readFileSync(path)
  assert.equal(data.length, stat.size)
  return data
}
function evidence (dir = root) {
  const read = (name, max) => capture(name, max, dir)
  const types = read('moa-types.tsv', 4096)
  const moa = types.toString('ascii').trimEnd().split('\n').slice(1).map(line => {
    const [name, id,,,,,,, file] = line.split('\t')
    assert.equal(file, 'moa-type-' + Number(id) + '.bin')
    return { name, body: read(file, 64) }
  })
  const lines = read('villager-data.tsv', 8192).toString('ascii').trimEnd().split('\n')
  assert.equal(lines.shift(), 'case\tfile\ttype\ttypeId\tprofession\tprofessionId\tlevel')
  const samples = lines.map(line => {
    const [, file, type, , name, id, level] = line.split('\t')
    assert.equal(file, 'villager-data-' + Number(id) + '.bin')
    return { name, type, level: Number(level), body: read(file, 15) }
  })
  return { [MOA]: { types, samples: moa }, [PROF]: { types: read('villager-types.tsv', 4096),
    professions: read('villager-professions.tsv', 8192), samples } }
}
function start (ev, extra = {}, dir = root) {
  const policy = buildPolicy({ loginOnly: { 'tacz:handshake': '1.0.14', 'tacztweaks:handshake': '2.15' } },
    { loginOnly: { 'tacz:handshake': createPw2TaCzEntityMappingSession, 'tacztweaks:handshake': createPw2TaczTweaksEarlyLogin } })
  const f = lab({ policy, localMobRegistryEvidence: ev, localSessionCommands: PW2_SESSION_COMMANDS,
    localDatapackBatch: PW2_DATAPACK_BATCH, ...extra })
  // Harness-local query indices. The capture contains original FML bodies,
  // not transport request IDs. Never send these bodies to a socket.
  f.emit(0, capture('early-tacz.bin', 400, dir), 'tacz:handshake')
  f.emit(1, capture('early-tacz-tweaks.bin', 443, dir), 'tacztweaks:handshake')
  const modList = capture('early-fml-modlist.bin', 65536, dir)
  const p = new Reader(modList); assert.equal(p.count(), 1)
  const info = parseModList(p)
  assert.equal(info.registries.length, 28); assert.equal(info.dataRegistries.length, 56)
  f.emit(2, modList)
  assert.deepEqual(f.failures, [])
  return f
}
function order (dir = root) {
  const rows = capture('requirements.tsv', 65536, dir).toString('ascii').trimEnd().split('\n').map(r => r.split('\t'))
    .filter(r => r[0] === 'registry-frame')
  assert.equal(rows.length, 28)
  assert.equal(new Set(rows.map(r => r[1])).size, rows.length)
  return rows.map(([, name, bytes], i) => {
    const body = capture('forge-registry-' + (i + 1) + '.bin', 1048576, dir)
    assert.equal(body.length, Number(bytes))
    const r = new Reader(body)
    assert.equal(r.count(), 3); assert.equal(r.resource(), name)
    return { ordinal: i + 1, id: i + 3, body, name }
  })
}
function ack (f, frame, n) {
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, n + 1)
  const a = f.sent.at(-1)
  assert.deepEqual([a.id, a.channel, a.payload], [frame.id, 'fml:handshake', integer(99)])
  const k = keys.indexOf(frame.name)
  if (k >= 0) {
    const view = f.session.getLocalMobRegistry(frame.name)
    assert.ok(Object.isFrozen(view))
    assert.equal(view, a.views[k], 'available to the consumer before the reply')
    assert.equal(view.count, k === 0 ? 5 : 18)
  }
}
test('same stock boot: original frame sequence and native consumer evidence before in-memory acceptance',
  { skip: !root }, t => {
    const frames = order(); const ev = evidence(); const f = start(ev)
    const reached = new Set()
    let stopped
    for (const frame of frames) {
      const before = f.sent.length
      f.emit(frame.id, frame.body)
      if (f.failures.length) {
        assert.ok(!keys.includes(frame.name) && frame.name !== 'minecraft:command_argument_type')
        assert.equal(f.failures.length, 1); assert.equal(f.sent.length, before)
        assert.ok(['UNSUPPORTED_REGISTRY', 'FML_MESSAGE_REJECTED'].includes(f.failures[0].code))
        assert.match(f.failures[0].message, /Unsupported (entry in|stock registry remapping)|No local registry decoder/)
        stopped = frame
        t.diagnostic('Original queue stopped without reply at ' + frame.ordinal + '/28 ' + frame.name + ': ' + f.failures[0].message)
        break
      }
      ack(f, frame, before)
      reached.add(frame.name)
      if (keys.includes(frame.name)) t.diagnostic('Ordered ' + frame.ordinal + '/28 ' + frame.name + ' verified before reply')
    }
    assert.ok(stopped, 'must not silently pass the still unsupported registry corpus')
    assert.throws(() => f.session.validatePlayStart({}), /Missing registry/)
    for (const k of keys) {
      if (reached.has(k)) continue
      const frame = frames.find(r => r.name === k)
      assert.ok(frame && frame.ordinal > stopped.ordinal)
      const isolated = start(ev); const n = isolated.sent.length
      isolated.emit(frame.id, frame.body)
      ack(isolated, frame, n)
      t.diagnostic('Separate isolated ' + k + ' replay; not counted as ordered progress')
    }
  })
test('same boot: wrong native consumer, absent snapshot, duplicate transaction or changed ID cannot publish or reply',
  { skip: !root }, () => {
    const frames = order()
    for (const k of keys) {
      const frame = frames.find(r => r.name === k)
      assert.ok(frame)
      for (const scenario of ['native-body', 'missing', 'trailing', 'duplicate', 'reassigned', 'unconfigured']) {
        const ev = evidence()
        let body = frame.body; let id = frame.id
        if (scenario === 'native-body') ev[k].samples.at(-1).body = ev[k].samples[0].body
        if (scenario === 'missing') body = Buffer.concat([integer(3), str(k), integer(0)])
        if (scenario === 'trailing') body = Buffer.concat([body, integer(0)])
        if (scenario === 'duplicate') id = 2
        if (scenario === 'unconfigured') delete ev[k]
        if (scenario === 'reassigned') {
          const r = new Reader(body); r.count(); r.resource(); assert.equal(r.bool(), true); r.count()
          r.resource(); const a = r.pos; const first = r.count()
          r.resource(); const b = r.pos; const second = r.count()
          assert.ok(first < 128 && second < 128 && first !== second, 'stock mapping uses one-byte IDs')
          body = Buffer.from(body); body[a] = second; body[b] = first
        }
        const f = start(ev); const n = f.sent.length
        f.emit(id, body)
        assert.equal(f.failures.length, 1, scenario)
        assert.equal(f.sent.length, n)
        assert.equal(f.session.getLocalMobRegistry(k), undefined)
        f.emit(frame.id + 100, frame.body)
        assert.equal(f.sent.length, n)
      }
    }
  })

const inventoryDir = process.env.OMNI_PW2_ITEM_POTION_SESSION_DIR

function inventoryEvidence (dir) {
  const cases = ['content', 'empty', 'cursor', 'modded', 'damaged', 'basket', 'shulker', 'potion-vanilla', 'potion-modded', 'potion-empty']
  const packets = Object.fromEntries(cases.map(label => {
    const file = 'stock-inventory-' + label + '.bin'
    return [file, capture(file, 65536, dir)]
  }))
  return { item: { authority: capture('item-authority.tsv', 1048576, dir),
    manifest: capture('stock-inventory.tsv', 65536, dir), packets },
  potion: { authority: capture('potion-authority.tsv', 65536, dir),
    samples: Object.fromEntries(['vanilla', 'modded', 'empty']
      .map(label => [label, packets['stock-inventory-potion-' + label + '.bin']])) } }
}
function startInventory (ev) {
  return start(evidence(inventoryDir), { localInventoryRegistryEvidence: ev }, inventoryDir)
}
function confirmInventory (f, frame, n) {
  ack(f, frame, n)
  const which = inventoryKeys.indexOf(frame.name)
  if (which < 0) return
  const view = f.session.getLocalInventoryRegistry(frame.name)
  assert.ok(view && Object.isFrozen(view))
  assert.equal(view.registry, frame.name)
  assert.equal(view.count, which === 0 ? 17064 : 104)
  assert.equal(view, f.sent.at(-1).inventory[which], 'typed state must be installed before any in-memory reply')
}

test('inventory replay is a strictly private opt-in, with no arbitrary installers or stock capability', () => {
  for (const invalid of [null, {}, { potion: {} }, { item: {}, install () {} }]) {
    assert.throws(() => lab({ localInventoryRegistryEvidence: invalid }), /Expected exclusive PW2 inventory/)
  }
  for (const props of [{ version: '1.20.2' }, { socket: {} }, { setSocket () {} }]) {
    assert.throws(() => lab({ localInventoryRegistryEvidence: { item: {} } }, props), /in-memory client/)
  }
  const policy = buildPolicy({ registries: { [ITEMS]: 'other' } },
    { registries: { [ITEMS]: { version: 'other', install () {} } } })
  assert.throws(() => lab({ localInventoryRegistryEvidence: { item: {} }, policy }), /Expected exclusive/)
  assert.throws(() => lab({ localInventoryRegistryEvidence: { item: {} } }), /original PW2 item authority/)
  const ordinary = lab({})
  assert.equal(ordinary.session.getLocalInventoryRegistry(ITEMS), undefined)
  assert.equal(ordinary.session.getLocalInventoryRegistry(POTIONS), undefined)
})

test('item/potion same boot: ordered original registry replay, with isolated proof if potion is beyond the stop',
  { skip: !inventoryDir }, t => {
    const frames = order(inventoryDir)
    const ev = inventoryEvidence(inventoryDir)
    const f = startInventory(ev)
    const seen = new Set()
    let stopped
    for (const frame of frames) {
      const before = f.sent.length
      f.emit(frame.id, frame.body)
      if (f.failures.length) {
        assert.equal(f.failures.length, 1)
        assert.equal(f.sent.length, before)
        if (frame.name === POTIONS) {
          assert.ok(!seen.has(ITEMS))
          assert.match(f.failures[0].message, /prior verified item state/)
        } else {
          assert.notEqual(frame.name, ITEMS, 'must prove the full item registry when reached')
          assert.match(f.failures[0].message, /Unsupported (entry in|stock registry remapping)|No local registry decoder/)
        }
        stopped = frame
        t.diagnostic('Ordered queue stopped without reply at ' + frame.ordinal + '/28 ' + frame.name + ': ' + f.failures[0].message)
        break
      }
      confirmInventory(f, frame, before)
      seen.add(frame.name)
      if (inventoryKeys.includes(frame.name)) {
        t.diagnostic('Ordered ' + frame.ordinal + '/28 ' + frame.name +
          ': installed ' + f.session.getLocalInventoryRegistry(frame.name).count + ' typed rows before reply')
      }
    }
    assert.ok(stopped, 'not a full stock session')
    assert.throws(() => f.session.validatePlayStart({}), /Missing registry/)
    if (!seen.has(ITEMS) || !seen.has(POTIONS)) {
      const isolated = startInventory(ev)
      for (const name of inventoryKeys) {
        const frame = frames.find(frame => frame.name === name)
        assert.ok(frame, name)
        const before = isolated.sent.length
        isolated.emit(frame.id, frame.body)
        confirmInventory(isolated, frame, before)
      }
      t.diagnostic('Separate item + potion proof: not treated as ordered progress')
    }
  })

function swapFirstIds (body) {
  const r = new Reader(body); r.count(); r.resource(); assert.equal(r.bool(), true); r.count(50000)
  r.resource(); const startA = r.pos; r.count(0x7fffffff); const endA = r.pos
  r.resource(); const startB = r.pos; r.count(0x7fffffff); const endB = r.pos
  assert.notDeepEqual(body.subarray(startA, endA), body.subarray(startB, endB))
  // Preserve original frame prefix, row keys and all tails, even if the
  // two VarInt encodings have different byte lengths.
  return Buffer.concat([body.subarray(0, startA), body.subarray(startB, endB),
    body.subarray(endA, startB), body.subarray(startA, endA), body.subarray(endB)])
}

test('same boot item/potion: no reply on wrong proof, absent snapshot, duplicate or swapped item/potion IDs',
  { skip: !inventoryDir }, () => {
    const frames = order(inventoryDir)
    const item = frames.find(f => f.name === ITEMS)
    const potion = frames.find(f => f.name === POTIONS)
    assert.ok(item && potion)
    for (const target of [item, potion]) {
      for (const mode of ['missing', 'trailing', 'duplicate', 'swap', 'native-sample', ...(target === potion ? ['no-potion-authority'] : [])]) {
        const ev = inventoryEvidence(inventoryDir)
        if (mode === 'native-sample' && target === item) {
          ev.item.packets['stock-inventory-damaged.bin'] = ev.item.packets['stock-inventory-empty.bin']
        }
        if (mode === 'native-sample' && target === potion) {
          ev.potion.samples.modded = ev.potion.samples.vanilla
          assert.throws(() => startInventory(ev), /potion specimen does not match/)
          continue
        }
        if (mode === 'no-potion-authority') delete ev.potion
        const f = startInventory(ev)
        if (target === potion) {
          const beforeItem = f.sent.length
          f.emit(item.id, item.body)
          confirmInventory(f, item, beforeItem)
        }
        const body = mode === 'missing' ? Buffer.concat([integer(3), str(target.name), integer(0)])
          : mode === 'swap' ? swapFirstIds(target.body)
            : mode === 'trailing' ? Buffer.concat([target.body, integer(0)]) : target.body
        const n = f.sent.length
        f.emit(mode === 'duplicate' ? 2 : target.id, body)
        assert.equal(f.failures.length, 1, target.name + ' ' + mode)
        assert.equal(f.sent.length, n)
        assert.equal(f.session.getLocalInventoryRegistry(target.name), undefined)
        f.emit(target.id + 100, target.body)
        assert.equal(f.sent.length, n)
      }
    }
    const attachLater = startInventory(inventoryEvidence(inventoryDir))
    const beforeAttach = attachLater.sent.length
    attachLater.client.socket = {}
    attachLater.emit(item.id, item.body)
    assert.match(attachLater.failures[0].message, /only available in an in-memory replay/)
    assert.equal(attachLater.sent.length, beforeAttach)

    const dependency = startInventory(inventoryEvidence(inventoryDir))
    const n = dependency.sent.length
    dependency.emit(potion.id, potion.body)
    assert.match(dependency.failures[0].message, /prior verified item state/)
    assert.equal(dependency.sent.length, n)
  })
