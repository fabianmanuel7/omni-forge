'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { CHANNELS, verifyMarkerCatalog, verifyMarkerDeclarations } = require('./pw2-marker-channels')
const { integer, list, str, mapPairs } = require('../codecs')
const { buildPolicy } = require('../policy')
const { inventory } = require('../../evidence/prehistoric-world-2-9.3.0.json')
const requirements = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const fixtures = path.join(__dirname, '../../evidence/fixtures')
const read = (dir, name) => readFileSync(path.join(dir, name))
const channelBytes = read(fixtures, 'pw2-native-channels.tsv')
const packetBytes = Buffer.concat([0, 1, 2, 3].map(n => read(fixtures, 'pw2-native-packets-' + n + '.tsv')))
const catalog = verifyMarkerCatalog(channelBytes, packetBytes)
const dirs = process.env.OMNI_PW2_MARKER_NATIVE_DIR

function synthetic (change = () => {}) {
  const cfg = {
    mods: inventory.mods.map(x => x[0]).concat('omni_pw2_post_login_probe'),
    channels: inventory.channels.map(x => x.slice(0, 2)).concat([
      ['fml:loginwrapper', 'FML3'], ['fml:play', 'FML3'], ['fml:handshake', 'FML3']
    ]),
    registries: requirements.registries.map(x => x.name), datapacks: [...requirements.datapackRegistries]
  }
  change(cfg)
  return Buffer.concat([integer(1), list(cfg.mods, str), mapPairs(cfg.channels), list(cfg.registries, str), list(cfg.datapacks, str)])
}

test('pinned server catalogs identify exactly four zero-indexed declarations', () => {
  const result = verifyMarkerDeclarations(catalog, synthetic())
  assert.deepEqual(result.map(x => x.name), CHANNELS)
  assert.ok(Object.isFrozen(result))
  assert.ok(Object.isFrozen(CHANNELS))
  assert.ok(Object.isFrozen(catalog))
  assert.ok(!result.some(x => x.name === 'deep_aether:main'))
  for (const marker of result) {
    assert.ok(Object.isFrozen(marker))
    assert.equal(marker.kind, 'server-declared-zero-indexed')
    assert.equal(marker.version, '1')
  }
})

test('each marker rejects all payloads without touching input or replying; cannot install as a PLAY handler', () => {
  for (const marker of verifyMarkerDeclarations(catalog, synthetic())) {
    for (const input of [Buffer.alloc(0), Buffer.from([0]), Buffer.from([255, 1]), new Proxy({}, { get () { assert.fail('read input') } })]) {
      assert.throws(() => marker.rejectPayload(input), /Unexpected payload/)
    }
    const profile = { channels: { [marker.name]: marker.version } }
    assert.throws(() => buildPolicy(profile, { channels: { [marker.name]: marker } }), { code: 'HANDLER_MISSING' })
    assert.equal(buildPolicy().channels.has(marker.name), false)
  }
})

test('rejects missing, changed and unobserved catalogs and lookalike proof objects', () => {
  for (const replacement of ['simple\t1', 'unobserved\t-', 'simple\t00']) {
    const changed = Buffer.from(channelBytes.toString().replace(/(deep_aether:deep_aether\t1\trejected\t)simple\t0/, '$1' + replacement))
    assert.throws(() => verifyMarkerCatalog(changed, packetBytes), /catalog changed/)
  }
  assert.throws(() => verifyMarkerCatalog(channelBytes, packetBytes.subarray(1)), /catalog changed/)
  assert.throws(() => verifyMarkerCatalog(channelBytes, Buffer.alloc(512 * 1024 + 1)), /catalog changed/)
  assert.throws(() => verifyMarkerDeclarations({ ...catalog }, synthetic()), /catalog proof/)
})

test('rejects a changed version, missing marker, wrong registry or mod, duplicates or stray bytes', () => {
  const changes = [
    c => { c.channels.find(row => row[0] === CHANNELS[0])[1] = '2' },
    c => { c.channels = c.channels.filter(row => row[0] !== CHANNELS[3]) },
    c => { c.channels[0] = [c.channels[1][0], c.channels[0][1]] },
    c => { c.mods[0] = 'other_mod' }, c => { c.registries[0] = 'lab:wrong' }, c => { c.datapacks.pop() }
  ]
  for (const change of changes) assert.throws(() => verifyMarkerDeclarations(catalog, synthetic(change)))
  const ok = synthetic()
  for (const bad of [Buffer.alloc(0), Buffer.alloc(65537), ok.subarray(1), ok.subarray(0, -1), Buffer.concat([ok, Buffer.from([0])])]) {
    assert.throws(() => verifyMarkerDeclarations(catalog, bad))
  }
})

test('fresh server batch: cross-checks native SimpleChannel inventory, original FML ModList and zero indexed payloads', { skip: !dirs }, () => {
  const proof = verifyMarkerCatalog(read(dirs, 'channel-inventory.tsv'), read(dirs, 'channel-packets.tsv'))
  const result = verifyMarkerDeclarations(proof, read(dirs, 'early-fml-modlist.bin'))
  assert.deepEqual(result.map(x => [x.name, x.version]), CHANNELS.map(n => [n, '1']))
})
