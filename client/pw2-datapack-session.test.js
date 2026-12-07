'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { PW2_DATAPACK_BATCH: batch } = require('./addons/pw2-datapack-batch')
const { buildPolicy, checkStatus, capabilityVersion } = require('./policy')
const { attachFml3, parseModList } = require('./fml3')
const { Reader, integer, list, mapPairs, str, wrap } = require('./codecs')
const { createPw2TaCzEntityMappingSession } = require('./addons/pw2-tacz-entity-sync')
const { createPw2TaczTweaksEarlyLogin } = require('./addons/pw2-tacz-tweaks')
const { datapackRegistries: names } = require('../evidence/fixtures/pw2-stock-login-requirements.json')
const { inventory: stock } = require('../evidence/prehistoric-world-2-9.3.0.json')

const native = process.env.OMNI_PW2_DATAPACK_SESSION_DIR
const channels = stock.channels.map(([name, version, required]) => ({ name, version, required }))
const early = Object.freeze({ 'tacz:handshake': '1.0.14', 'tacztweaks:handshake': '2.15' })
const factories = { 'tacz:handshake': createPw2TaCzEntityMappingSession, 'tacztweaks:handshake': createPw2TaczTweaksEarlyLogin }
const syntheticModList = advertised => Buffer.concat([
  integer(1), list([], str), mapPairs([]), list([], str), list(advertised, str)
])
function lab (opts = {}) {
  const client = new EventEmitter()
  client.version = '1.20.1'
  const sent = []; const failures = []; const reports = []
  client.write = (event, packet) => sent.push({ event, ...packet })
  const policy = opts.policy || buildPolicy()
  const fml = attachFml3(client, { inventory: { channels: new Map(channels.map(c => [c.name, c])) },
    policy, onFailure: e => failures.push(e), report: (event, data) => reports.push({ event, data }),
    localDatapackBatch: batch, ...opts })
  let next = 1
  const emit = (channel, bytes) => client.emit('login_plugin_request', {
    messageId: next++, channel: 'fml:loginwrapper', data: wrap(channel, bytes)
  })
  return { client, fml, policy, sent, failures, reports, emit }
}
function capture (name, max) {
  const p = join(native, name)
  const stat = statSync(p)
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
  const bytes = readFileSync(p)
  assert.equal(bytes.length, stat.size)
  return bytes
}

test('batch role is exact, exclusive, absent by default and requires all advertised keys', () => {
  for (const fake of [null, false, true, { ...batch }]) assert.throws(() => lab({ localDatapackBatch: fake }), /exclusive original/)
  const individual = buildPolicy({ datapackRegistries: { 'example:test': 'codec' } },
    { datapackRegistries: { 'example:test': { version: 'codec', decode () {} } } })
  assert.throws(() => lab({ policy: individual }), /exclusive original/)
  const missing = lab({ localDatapackBatch: undefined })
  missing.emit('fml:handshake', syntheticModList(names))
  assert.equal(missing.failures[0].code, 'UNSUPPORTED_DATAPACK_REGISTRY')
  assert.equal(missing.sent.length, 0)
  for (const invalid of [[], names.slice(1), [...names.slice(1), 'other:extra']]) {
    const f = lab()
    f.emit('fml:handshake', syntheticModList(invalid))
    assert.equal(f.failures[0].code, 'UNSUPPORTED_DATAPACK_REGISTRY')
    assert.equal(f.sent.length, 0)
  }
})

test('original NBT field and explicit physical bounds are mandatory; failures publish nothing', () => {
  const broken = [
    { type: 'compound', value: {} }, Buffer.alloc(512 * 1024 + 1),
    Buffer.from('0a0000', 'hex'), Buffer.from('0a00000001', 'hex'), // EOF or extra bytes
    Buffer.from('0a00010900', 'hex'), // named root
    Buffer.from('0a0000090000000000000100', 'hex'), // nonempty END list
    Buffer.from('0a00000b00007fffffff00', 'hex'), // huge int array
    Buffer.from('0a00000300095f5f70726f746f5f5f0000000000', 'hex'), // reserved object key
    Buffer.from('0a00000300016100000001030001610000000200', 'hex'), // duplicate name cannot round-trip
    Buffer.concat([Buffer.from('0a0000', 'hex'), Buffer.from('0a0000'.repeat(50), 'hex'), Buffer.alloc(51)])
  ]
  for (const bad of broken) {
    const f = lab()
    f.emit('fml:handshake', syntheticModList(names))
    assert.deepEqual(f.failures, [])
    assert.throws(() => f.fml.validatePlayStart({ dimensionCodec: bad }), { code: 'INVALID_DATAPACK_REGISTRY' })
    assert.equal(f.fml.getDatapackRegistry(names[0]), undefined)
    assert.equal(f.reports.some(r => r.event === 'forge_datapack_registry'), false)
    assert.throws(() => f.fml.validatePlayStart({ dimensionCodec: bad }), /Closed or repeated/)
  }
})

test('original early query bodies and ModList advance to an unsupported stock registry, never a live join',
  { skip: !native }, t => {
    const policy = buildPolicy({ loginOnly: early }, { loginOnly: factories })
    assert.throws(() => checkStatus({ version: { protocol: 763 },
      forgeData: { fmlNetworkVersion: 3, channels, mods: [] } }, policy, {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
    const f = lab({ policy })
    f.emit('tacz:handshake', capture('early-tacz.bin', 400))
    f.emit('tacztweaks:handshake', capture('early-tacz-tweaks.bin', 443))
    const body = capture('early-fml-modlist.bin', 65536)
    const m = new Reader(body)
    assert.equal(m.count(), 1)
    const original = parseModList(m)
    assert.equal(original.dataRegistries.length, 56)
    assert.equal(original.registries.length, 28)
    f.emit('fml:handshake', body)
    assert.deepEqual(f.failures, [])
    assert.equal(f.sent.length, 2)
    const wrapper = new Reader(f.sent[1].data)
    assert.equal(wrapper.resource(), 'fml:handshake')
    const response = new Reader(wrapper.bytes())
    wrapper.finish()
    assert.equal(response.count(), 2)
    assert.deepEqual(response.list(r => r.string()), [])
    assert.deepEqual(response.list(r => [r.resource(), r.string()]),
      [...original.channels].filter(([name, version]) => capabilityVersion(policy, name) === version))
    assert.equal(response.count(), 0)
    response.finish()
    assert.equal(f.fml.getDatapackRegistry(names[0]), undefined)
    let stopped
    for (let i = 1; i <= 28; i++) {
      const frame = capture('forge-registry-' + i + '.bin', 1024 * 1024)
      const header = new Reader(frame)
      assert.equal(header.count(), 3)
      const name = header.resource()
      const writes = f.sent.length
      f.emit('fml:handshake', frame)
      if (f.failures.length) {
        assert.match(f.failures[0].message, /Unsupported (Forge command argument type|entry in|stock registry remapping)|No local registry decoder/)
        assert.equal(f.sent.length, writes, 'failed installation must not ACK')
        stopped = name
        t.diagnostic('original registry frame ' + i + ': ' + name + ' -> ' + f.failures[0].code + ': ' + f.failures[0].message)
        break
      }
    }
    assert.ok(stopped, 'complete queue not supported by the current profile')
    assert.equal(f.fml.getDatapackRegistry(names[0]), undefined)
  })

test('isolated downstream phase publishes all 339 original rows atomically and only once', { skip: !native }, t => {
  const original = capture('full-dimension-codec.nbt', 512 * 1024)
  // Synthetic no-snapshot ModList isolates validatePlayStart from upstream
  // blockers tested above. No edits to the original queue; no socket/client join.
  const f = lab()
  f.emit('fml:handshake', syntheticModList(names))
  assert.deepEqual(f.failures, [])
  assert.ok(names.every(key => f.fml.getDatapackRegistry(key) === undefined))
  f.fml.validatePlayStart({ dimensionCodec: original })
  let rows = 0
  for (const key of names) {
    const { byId, byName } = f.fml.getDatapackRegistry(key)
    assert.equal(byId.size, byName.size)
    rows += byId.size
  }
  assert.equal(rows, 339)
  t.diagnostic('isolated PlayStart: 56 registries / 339 rows, ' + original.length + ' native bytes, sha256=' +
    require('node:crypto').createHash('sha256').update(original).digest('hex'))
  assert.equal(f.reports.filter(x => x.event === 'forge_datapack_registry').length, 56)
  assert.throws(() => f.fml.validatePlayStart({ dimensionCodec: original }), /Closed or repeated/)
  // Test both native framing defects and a late semantic failure after
  // earlier decoders have already produced staged rows. Nothing publishes.
  const { proto } = require('prismarine-nbt')
  const damaged = proto.parsePacketBuffer('nbt', original).data
  const twilight = damaged.value['twilight:restrictions'].value.value.value.value
  twilight.at(-1).id.value = twilight[0].id.value
  for (const bad of [original.subarray(0, -1), Buffer.concat([original, Buffer.of(0)]), proto.createPacketBuffer('nbt', damaged)]) {
    const b = lab()
    b.emit('fml:handshake', syntheticModList(names))
    assert.throws(() => b.fml.validatePlayStart({ dimensionCodec: bad }), { code: 'INVALID_DATAPACK_REGISTRY' })
    assert.ok(names.every(key => b.fml.getDatapackRegistry(key) === undefined))
    assert.equal(b.reports.some(r => r.event === 'forge_datapack_registry'), false)
  }
})
