'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { attachFml3, parseModList } = require('./fml3')
const { Reader, integer, list, str, wrap } = require('./codecs')
const { buildPolicy } = require('./policy')
const { PW2_SESSION_COMMANDS } = require('./addons/pw2-session-commands')
const { PW2_DATAPACK_BATCH } = require('./addons/pw2-datapack-batch')
const { createPw2TaCzEntityMappingSession } = require('./addons/pw2-tacz-entity-sync')
const { createPw2TaczTweaksEarlyLogin } = require('./addons/pw2-tacz-tweaks')
const { inventory: stock } = require('../evidence/prehistoric-world-2-9.3.0.json')
const MOA = 'aether:moa_type'; const PROF = 'minecraft:villager_profession'
const keys = [MOA, PROF]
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
    sent.push({ id: packet.messageId, channel, payload, views: keys.map(k => session.getLocalMobRegistry(k)) })
  }
  session = attachFml3(c, { policy: buildPolicy(), inventory, onFailure: e => failures.push(e), report () {}, ...opts })
  const emit = (messageId, data, channel = 'fml:handshake') =>
    c.emit('login_plugin_request', { messageId, channel: 'fml:loginwrapper', data: wrap(channel, data) })
  return { sent, failures, session, emit }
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

const root = process.env.OMNI_PW2_MOB_SESSION_INTEGRATION_DIR
function capture (name, max) {
  assert.match(name, /^[a-z0-9-]+\.(tsv|bin)$/)
  const path = join(root, name)
  const stat = statSync(path)
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
  const data = readFileSync(path)
  assert.equal(data.length, stat.size)
  return data
}
function evidence () {
  const types = capture('moa-types.tsv', 4096)
  const moa = types.toString('ascii').trimEnd().split('\n').slice(1).map(line => {
    const [name, id,,,,,,, file] = line.split('\t')
    assert.equal(file, 'moa-type-' + Number(id) + '.bin')
    return { name, body: capture(file, 64) }
  })
  const lines = capture('villager-data.tsv', 8192).toString('ascii').trimEnd().split('\n')
  assert.equal(lines.shift(), 'case\tfile\ttype\ttypeId\tprofession\tprofessionId\tlevel')
  const samples = lines.map(line => {
    const [, file, type, , name, id, level] = line.split('\t')
    assert.equal(file, 'villager-data-' + Number(id) + '.bin')
    return { name, type, level: Number(level), body: capture(file, 15) }
  })
  return { [MOA]: { types, samples: moa }, [PROF]: { types: capture('villager-types.tsv', 4096),
    professions: capture('villager-professions.tsv', 8192), samples } }
}
function start (ev) {
  const policy = buildPolicy({ loginOnly: { 'tacz:handshake': '1.0.14', 'tacztweaks:handshake': '2.15' } },
    { loginOnly: { 'tacz:handshake': createPw2TaCzEntityMappingSession, 'tacztweaks:handshake': createPw2TaczTweaksEarlyLogin } })
  const f = lab({ policy, localMobRegistryEvidence: ev, localSessionCommands: PW2_SESSION_COMMANDS,
    localDatapackBatch: PW2_DATAPACK_BATCH })
  // Harness-local query indices. The capture contains original FML bodies,
  // not transport request IDs. Never send these bodies to a socket.
  f.emit(0, capture('early-tacz.bin', 400), 'tacz:handshake')
  f.emit(1, capture('early-tacz-tweaks.bin', 443), 'tacztweaks:handshake')
  const modList = capture('early-fml-modlist.bin', 65536)
  const p = new Reader(modList); assert.equal(p.count(), 1)
  const info = parseModList(p)
  assert.equal(info.registries.length, 28); assert.equal(info.dataRegistries.length, 56)
  f.emit(2, modList)
  assert.deepEqual(f.failures, [])
  return f
}
function order () {
  const rows = capture('requirements.tsv', 65536).toString('ascii').trimEnd().split('\n').map(r => r.split('\t'))
    .filter(r => r[0] === 'registry-frame')
  assert.equal(rows.length, 28)
  assert.equal(new Set(rows.map(r => r[1])).size, rows.length)
  return rows.map(([, name, bytes], i) => {
    const body = capture('forge-registry-' + (i + 1) + '.bin', 1048576)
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
