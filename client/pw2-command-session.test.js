'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { existsSync, readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { attachFml3, parseModList, readSnapshot } = require('./fml3')
const { attachPw2PlayCommandParser, normalize } = require('./session')
const { createPw2CandidateProfile } = require('./pw2-candidate-profile')
const ProtocolClient = require('minecraft-protocol/src/client')
const { Reader, integer, list, mapPairs, str, wrap } = require('./codecs')
const { buildPolicy, capabilityVersion, checkStatus } = require('./policy')
const { PW2_SESSION_COMMANDS: commands } = require('./addons/pw2-session-commands')
const { PW2_DATAPACK_BATCH: batch } = require('./addons/pw2-datapack-batch')
const { createPw2TaCzEntityMappingSession } = require('./addons/pw2-tacz-entity-sync')
const { createPw2TaczTweaksEarlyLogin } = require('./addons/pw2-tacz-tweaks')
const { inventory: stock } = require('../evidence/prehistoric-world-2-9.3.0.json')
const { datapackRegistries: allDatapacks } = require('../evidence/fixtures/pw2-stock-login-requirements.json')

const name = 'minecraft:command_argument_type'
const fmlChannel = 'fml:handshake'
const registryHeader = Buffer.concat([integer(3), str(name)])
const names = readFileSync(join(__dirname, '../evidence/fixtures/pw2-native-command-arguments.tsv'), 'ascii')
  .trimEnd().split('\n').slice(1).map(row => row.split('\t')[0])
const advertised = (keys = [name], datapacks = []) => Buffer.concat([integer(1), list([], str), mapPairs([]), list(keys, str), list(datapacks, str)])
const encodeEntries = pairs => list(pairs, ([k, v]) => Buffer.concat([str(k), integer(v)]))
const snapshot = (pairs, tail = Buffer.alloc(3)) => Buffer.concat([registryHeader, integer(1), encodeEntries(pairs), tail])
const channels = stock.channels.map(([name, version, required]) => ({ name, version, required }))
const inventory = { channels: new Map(channels.map(row => [row.name, row])) }

function lab (opts = {}, clientProps = {}) {
  const sent = []; const failures = []; const reports = []
  const client = Object.assign(new EventEmitter(), { version: '1.20.1' }, clientProps)
  let session
  client.write = (event, packet) => {
    assert.equal(event, 'login_plugin_response')
    const wrapper = new Reader(packet.data)
    const channel = wrapper.resource(); const payload = wrapper.bytes()
    wrapper.finish()
    sent.push({ channel, id: packet.messageId, payload, schemaAtWrite: session.getLocalCommandSchema() })
  }
  session = attachFml3(client, { policy: buildPolicy(), inventory, localSessionCommands: commands,
    onFailure: error => failures.push(error), report: (type, data) => reports.push({ type, data }), ...opts })
  const emit = (id, body, channel = fmlChannel) => client.emit('login_plugin_request',
    { messageId: id, channel: 'fml:loginwrapper', data: wrap(channel, body) })
  return { session, client, sent, failures, reports, emit }
}

test('PW2 schema is exclusive, offline only, version-specific, and not a default capability', () => {
  for (const fake of [null, true, { ...commands }]) {
    assert.throws(() => lab({ localSessionCommands: fake }), /in-memory client/)
  }
  for (const props of [{ version: '1.20.2' }, { setSocket () {} }, { socket: {} }]) {
    assert.throws(() => lab({}, props), /in-memory client/)
  }
  const policy = buildPolicy({ registries: { [name]: 'another' } }, { registries: { [name]: { version: 'another', install () {} } } })
  assert.throws(() => lab({ policy }), /exclusive/)
  const ordinary = lab({ localSessionCommands: undefined })
  ordinary.emit(0, advertised())
  ordinary.emit(1, snapshot([['backpacked:backpack', 0]]))
  assert.match(ordinary.failures[0].message, /Unsupported Forge command argument type/)
  assert.equal(ordinary.sent.length, 1)
  assert.equal(ordinary.session.getLocalCommandSchema(), undefined)
})

test('typed schema is fully installed before reply, private to one session and bound to received IDs', () => {
  const pairs = names.map((key, i) => [key, 256 + i])
  const run = rows => {
    const f = lab()
    assert.equal(f.session.getLocalCommandSchema(), undefined)
    f.emit(1, advertised())
    f.emit(2, snapshot(rows))
    assert.deepEqual(f.failures, [])
    assert.equal(f.sent.length, 2)
    const atAck = f.sent[1]
    assert.deepEqual([atAck.channel, atAck.id, atAck.payload], [fmlChannel, 2, integer(99)])
    assert.equal(atAck.schemaAtWrite, f.session.getLocalCommandSchema())
    assert.ok(Object.isFrozen(atAck.schemaAtWrite))
    assert.equal(atAck.schemaAtWrite.count, rows.length)
    for (const [n, id] of rows) {
      assert.equal(atAck.schemaAtWrite.getById(id), n)
      assert.equal(atAck.schemaAtWrite.getByName(n), id)
    }
    // No custom schema installed on a live minecraft-protocol deserializer.
    assert.equal(f.client.customPackets, undefined)
    return atAck.schemaAtWrite
  }
  const first = run(pairs)
  const second = run(pairs.map(([n, id]) => [n, id + 512]))
  assert.notEqual(first, second)
  assert.equal(first.getById(pairs[0][1]), pairs[0][0])
  assert.equal(second.getById(pairs[0][1]), undefined)
})

test('missing, changed or malformed snapshot and duplicate query ID publish and acknowledge nothing', () => {
  const pairs = names.map((key, i) => [key, i])
  const missing = lab()
  missing.emit(0, advertised([]))
  assert.equal(missing.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.deepEqual(missing.sent, [])
  const complete = snapshot(pairs)
  const aliased = Buffer.concat([mapPairs([[names[0], names[1]]]), integer(0), integer(0)])
  for (const [id, body] of [[0, complete], [1, Buffer.concat([registryHeader, integer(0)])],
    [1, snapshot(pairs.slice(1))], [1, snapshot([['other:unknown', 0], ...pairs.slice(1)])],
    [1, snapshot([['\uFEFF' + pairs[0][0], 0], ...pairs.slice(1)])],
    [1, snapshot([[pairs[0][0], 1], ...pairs.slice(1)])], [1, snapshot(pairs, aliased)],
    [1, complete.subarray(0, -1)], [1, Buffer.concat([complete, integer(0)])]]) {
    const f = lab()
    f.emit(0, advertised())
    f.emit(id, body)
    assert.equal(f.failures.length, 1)
    assert.equal(f.sent.length, 1)
    assert.equal(f.session.getLocalCommandSchema(), undefined)
    assert.ok(!f.reports.some(row => row.type === 'forge_registry'))
    f.emit(2, complete)
    assert.equal(f.sent.length, 1, 'a closed lane never resumes')
  }
})

test('live command mode is exclusive and snapshots do not imply PLAY or new negotiated channels', () => {
  const { profile } = createPw2CandidateProfile()
  const diagnostic = { host: '127.0.0.1', username: 'PW2OfflineLab', profile, localTest: true, diagnosticJoin: true }
  assert.throws(() => normalize({ ...diagnostic, pw2LiveCommands: true }), { code: 'INVALID_PW2_COMMAND_MODE' })
  assert.equal(normalize({ ...diagnostic, pw2LiveDatapacks: true, pw2LiveCommands: true }).pw2LiveCommands, true)
  const props = { omniLoopbackDiagnostic: true, setSocket () {} }
  const options = { localSessionCommands: undefined, liveSessionCommands: commands, localDatapackBatch: batch }
  for (const bad of [{ liveSessionCommands: { ...commands } }, { localDatapackBatch: undefined },
    { localSessionCommands: commands }]) assert.throws(() => lab({ ...options, ...bad }, props), /exclusive/)
  assert.throws(() => lab(options, { ...props, omniLoopbackDiagnostic: false }), /exclusive/)
  assert.throws(() => lab(options, { ...props, setSocket: undefined }), /exclusive/)
  const f = lab(options, props)
  f.emit(1, advertised([name], allDatapacks))
  const reply = new Reader(f.sent[0].payload)
  assert.equal(reply.count(), 2)
  assert.deepEqual(reply.list(p => p.string()), [])
  assert.deepEqual(reply.list(p => [p.resource(), p.string()]), [])
  assert.equal(reply.count(), 0)
  reply.finish()
  const pairs = names.map((key, i) => [key, 333 + i])
  f.emit(2, snapshot(pairs))
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent[1].schemaAtWrite.count, 85)
  assert.equal(f.sent[1].schemaAtWrite.getByName('backpacked:backpack'), new Map(pairs).get('backpacked:backpack'))
  assert.equal(f.client.customPackets, undefined)
  assert.deepEqual(f.reports.find(row => row.type === 'forge_command_schema')?.data, { name, entries: 85 })
  assert.throws(() => f.session.consumeLiveCommandTree(Buffer.of(1, 0, 0, 0)), { code: 'INVALID_PW2_COMMAND_TREE' })
  assert.throws(() => f.session.validateSessionComplete(), { code: 'MISSING_PW2_COMMAND_TREE' })
})

test('pinned per-client PLAY deserializer decodes original PW2 commands without invoking its vanilla tree handler', () => {
  const pairs = names.map((key, i) => [key, 333 + i])
  const schema = commands.install({ entries: new Map(pairs), aliases: new Map(), overrides: new Map(), blocked: [] })
  // Two real Brigadier node layouts: root with child 1, then a typed
  // backpack argument whose audited template takes exactly zero bytes.
  const id = schema.getByName('backpacked:backpack')
  const body = Buffer.concat([Buffer.of(2, 0, 1, 1, 2, 0), str('pack'), integer(id), integer(0)])
  const trueWire = Buffer.concat([Buffer.of(0x10), body])
  const c = new ProtocolClient(false, '1.20.1', undefined, true)
  const unmodified = new ProtocolClient(false, '1.20.1', undefined, true)
  let consumed = 0
  attachPw2PlayCommandParser(c, bytes => {
    consumed++
    const tree = schema.decodeTree(bytes)
    assert.deepEqual(schema.encodeTree(tree), body)
    return { nodes: tree.nodes.length }
  })
  const handshakeParser = c.deserializer.parsePacketBuffer
  c.state = 'login'
  assert.equal(c.deserializer.parsePacketBuffer, handshakeParser)
  c.state = 'play'
  unmodified.state = 'play'
  let event
  c.on('omni_pw2_command_tree', summary => { event = summary })
  c.on('declare_commands', () => assert.fail('unexpected vanilla command consumer'))
  c.deserializer.write(trueWire)
  assert.deepEqual(event, { nodes: 2 })
  assert.equal(consumed, 1)
  assert.throws(() => c.deserializer.parsePacketBuffer(Buffer.concat([Buffer.of(0x90, 0), body])),
    { code: 'INVALID_PW2_COMMAND_TREE' })
  assert.throws(() => c.deserializer.parsePacketBuffer(Buffer.concat([trueWire, Buffer.of(0)])), /trailing/)
  assert.equal(unmodified.deserializer.parsePacketBuffer, handshakeParser)
  // Other packets still go through the pinned unmodified vanilla parser.
  const time = Buffer.concat([Buffer.of(0x5e), Buffer.alloc(16)])
  assert.deepEqual(c.deserializer.parsePacketBuffer(time), unmodified.deserializer.parsePacketBuffer(time))
})

const native = process.env.OMNI_PW2_SESSION_INTEGRATION_DIR
function capture (file, limit) {
  const path = join(native, file)
  const stat = statSync(path)
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= limit, file)
  const data = readFileSync(path)
  assert.equal(data.length, stat.size)
  return data
}

test('native early bodies, ModList and original registry order: exact command IDs, no reply on next unsupported frame',
  { skip: !native }, t => {
    const early = { 'tacz:handshake': '1.0.14', 'tacztweaks:handshake': '2.15' }
    const factories = { 'tacz:handshake': createPw2TaCzEntityMappingSession, 'tacztweaks:handshake': createPw2TaczTweaksEarlyLogin }
    const create = () => buildPolicy({ loginOnly: early }, { loginOnly: factories })
    assert.throws(() => checkStatus({ version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, channels, mods: [] } },
      create(), {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
    const modList = capture('early-fml-modlist.bin', 65536)
    const original = new Reader(modList)
    assert.equal(original.count(), 1)
    const m = parseModList(original)
    assert.equal(m.registries.length, 28)
    assert.equal(m.dataRegistries.length, 56)
    const start = () => {
      const policy = create()
      const f = lab({ policy, localDatapackBatch: batch })
      // The saved payloads have no transport transaction IDs. Assign unique
      // indices in the harness; all command/template IDs come from the capture.
      f.emit(0, capture('early-tacz.bin', 400), 'tacz:handshake')
      f.emit(1, capture('early-tacz-tweaks.bin', 443), 'tacztweaks:handshake')
      f.emit(2, modList)
      assert.deepEqual(f.failures, [])
      assert.equal(f.sent.length, 2)
      const reply = new Reader(f.sent.at(-1).payload)
      assert.equal(reply.count(), 2)
      assert.deepEqual(reply.list(r => r.string()), [])
      assert.deepEqual(reply.list(r => [r.resource(), r.string()]),
        [...m.channels].filter(([n, v]) => capabilityVersion(policy, n) === v))
      assert.equal(reply.count(), 0)
      reply.finish()
      return f
    }

    const requirements = capture('requirements.tsv', 65536).toString('ascii').trimEnd().split('\n')
      .map(line => line.split('\t')).filter(([kind]) => kind === 'registry-frame')
    assert.equal(requirements.length, 28)
    const commandIndex = requirements.findIndex(row => row[1] === name)
    assert.ok(commandIndex >= 0)
    function checkCommands (schema, r) {
      assert.equal(r.bool(), true)
      const decoded = readSnapshot(r)
      assert.equal(decoded.entries.size, 85)
      assert.equal(schema.count, decoded.entries.size)
      for (const [n, id] of decoded.entries) {
        assert.equal(schema.getByName(n), id)
        assert.equal(schema.getById(id), n)
      }
      const specimen = capture('remaining-command-quarry-list.bin', 512)
      const tree = schema.decodeTree(specimen)
      assert.deepEqual(schema.encodeTree(tree), specimen)
      assert.deepEqual(tree.nodes.filter(n => n.parser).map(n => n.parser), ['quarryplus:config_argument', 'brigadier:integer'])
      assert.deepEqual(tree.nodes[2].properties, { allowedValues: ['fast', 'fósil', 'slow'] })
      assert.deepEqual(tree.nodes[3].properties, { min: -31, max: 999 })
      if (existsSync(join(native, 'stock-command-tree.bin'))) {
        const full = capture('stock-command-tree.bin', 1048576)
        const dispatch = schema.decodeTree(full)
        assert.deepEqual(schema.encodeTree(dispatch), full)
        t.diagnostic('Original dispatcher: ' + dispatch.nodes.length + ' nodes / ' + full.length +
          ' bytes round-tripped by the replay-installed session schema.')
      }
    }
    const f = start()
    let stopped = -1
    for (let i = 0; i < requirements.length; i++) {
      const frame = capture('forge-registry-' + (i + 1) + '.bin', 1048576)
      const r = new Reader(frame)
      assert.equal(r.count(), 3)
      const n = r.resource()
      assert.equal(n, requirements[i][1])
      assert.equal(frame.length, Number(requirements[i][2]))
      const before = f.sent.length
      f.emit(3 + i, frame)
      if (f.failures.length) {
        assert.notEqual(n, name, 'the exact command registry must install')
        assert.equal(f.sent.length, before)
        const err = f.failures[0]
        assert.match(err.message, /Unsupported (entry in|stock registry remapping)|No local registry decoder/)
        t.diagnostic('Queue stopped without ACK at registry ' + (i + 1) + '/28 ' + n + ': ' + err.message)
        stopped = i
        break
      }
      assert.equal(f.sent.length, before + 1)
      const reply = f.sent.at(-1)
      assert.deepEqual([reply.id, reply.channel, reply.payload], [3 + i, fmlChannel, integer(99)])
      if (n === name) {
        checkCommands(reply.schemaAtWrite, r)
        t.diagnostic('Ordered original queue: installed 85 command IDs before replying to registry ' + (i + 1) + '/28.')
      }
    }
    assert.ok(stopped >= 0, 'the current lab candidate must not silently pass all registries')
    assert.throws(() => f.session.validatePlayStart({}), /Missing registry/)
    if (stopped < commandIndex) {
      // Forge registry order may change across boots. Preserve that first
      // failure; exercise the genuine command frame in an explicitly isolated
      // second replay, never by splicing the failed queue back together.
      assert.equal(f.session.getLocalCommandSchema(), undefined)
      const separate = start()
      const frame = capture('forge-registry-' + (commandIndex + 1) + '.bin', 1048576)
      const r = new Reader(frame)
      assert.equal(r.count(), 3)
      assert.equal(r.resource(), name)
      separate.emit(3 + commandIndex, frame)
      assert.deepEqual(separate.failures, [])
      assert.deepEqual(separate.sent.at(-1).payload, integer(99))
      checkCommands(separate.sent.at(-1).schemaAtWrite, r)
      t.diagnostic('Separately verified native command frame; the ordered prefix did not reach it.')
    }
  })
