'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { parseEndpoint, canonicalInventory, fingerprint, parseStatus, inspect } = require('./prehistoric-status')

const s = value => [Buffer.byteLength(value), ...Buffer.from(value)]

function sample ({ protocol = 763, fml = 3, truncated = false, flag = 0, version = '1' } = {}) {
  const bytes = [Number(truncated), 0, 1, 2, ...s('dino'), ...s('1.0'), ...s('main'), ...s(version), flag, 0]
  let d = String.fromCharCode(bytes.length, 0)
  let bits = 0; let acc = 0
  for (const b of bytes) {
    acc |= b << bits
    bits += 8
    if (bits >= 15) {
      d += String.fromCharCode(acc & 0x7fff)
      bits -= 15
      acc >>>= 15
    }
  }
  if (bits) d += String.fromCharCode(acc)
  return { version: { protocol }, forgeData: { fmlNetworkVersion: fml, d } }
}

const inventory = canonicalInventory(parseStatus(sample()))
const baseline = { inventory, statusSha256: fingerprint(inventory) }

test('explicit target, validated port, and no login options', () => {
  assert.equal(parseEndpoint(['--host', 'my.example']).port, undefined)
  assert.deepEqual(parseEndpoint(['--host', '::1', '--port', '25703', '--details']), { host: '::1', port: 25703, details: true })
  for (const args of [[], ['--host', 'https://a'], ['--host', 'foo..bar'], ['--host', 'ab:25565'],
    ['--host', 'localhost', '--port', '0'], ['--host', 'localhost', '--port', '1e3'],
    ['--host', 'localhost', '--username', 'Robot']]) {
    assert.throws(() => parseEndpoint(args))
  }
})

test('exact status fingerprint is distinct from successful join', () => {
  const result = inspect(sample(), baseline, true)
  assert.equal(result.inventoryMatchesLocalFixture, true)
  assert.equal(result.joinVerified, false)
  assert.equal(result.requiredChannelsMissingInCoreClient, 1)
  assert.deepEqual(result.missing, [{ name: 'dino:main', version: '1' }])
  assert.deepEqual(result.inventoryDifferences.channels.changed, [])
})

test('required Forge channel marks false; version or flag drift is detected', () => {
  const optional = inspect(sample({ flag: 1 }), baseline, true)
  assert.equal(optional.inventoryMatchesLocalFixture, false)
  assert.equal(optional.requiredChannelsMissingInCoreClient, 0)
  assert.deepEqual(optional.inventoryDifferences.channels.changed, ['dino:main'])
  const version = inspect(sample({ version: '2' }), baseline, true)
  assert.equal(version.inventoryMatchesLocalFixture, false)
  assert.deepEqual(version.inventoryDifferences.channels.changed, ['dino:main'])
  assert.throws(() => inspect(sample(), { ...baseline, statusSha256: '0' }), /integrity/)
})

test('ambiguous status does not produce a coverage result', () => {
  assert.throws(() => inspect(sample({ protocol: 764 }), baseline), /protocol/)
  assert.throws(() => inspect(sample({ fml: 2 }), baseline), /FML3/)
  assert.throws(() => inspect(sample({ truncated: true }), baseline), /Incomplete/)
  assert.throws(() => inspect({ version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3 } }, baseline), /Invalid Forge status/)
})

test('canonical fingerprint is independent of wire order', () => {
  const mods = [{ id: 'foo', version: '1.0' }, { id: 'bar', version: null }]
  const channels = [{ name: 'foo:y', version: '2', required: false }, { name: 'bar:x', version: '1', required: true }]
  assert.equal(fingerprint(canonicalInventory({ mods, channels })),
    fingerprint(canonicalInventory({ mods: [...mods].reverse(), channels: [...channels].reverse() })))
})
