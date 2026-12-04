'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const {
  IDS, decodeZetaClientbound: decode, compileZetaLocalFlags, encodeZetaPlayUpdate,
  createZetaObserver, createZetaChannelFromLocalFlags
} = require('./pack-zeta')

function originalProof () {
  const path = process.env.OMNI_ZETA_GOLDEN ?? join(__dirname, 'pack-zeta-golden.txt')
  const rows = readFileSync(path, 'utf8').trimEnd().split('\n')
  const flags = new Map()
  const packets = new Map()
  for (const row of rows) {
    const [prefix, key, value] = row.split(' ')
    if (prefix === 'OMNI_ZETA_FLAG') {
      assert.ok(value === 'true' || value === 'false')
      flags.set(key, value === 'true')
    } else {
      assert.equal(prefix, 'OMNI_ZETA_PACKET')
      packets.set(key, Buffer.from(value, 'hex'))
    }
  }
  return { flags, packets }
}

test('exact Java serializer covers all four directions, signed hash and multiword BitSet', () => {
  const { flags, packets } = originalProof()
  assert.equal(packets.size, 5)
  assert.ok(flags.size > 1)
  const local = compileZetaLocalFlags(flags)
  const login = decode(packets.get('live_login_s2c'), 'login')
  assert.equal(login.expectedHash, local.expectedHash)
  assert.equal(login.expectedLength, flags.size)
  assert.deepEqual(login.words, local.words)
  assert.deepEqual(decode(packets.get('live_play_s2c'), 'play'), login)
  const adapter = createZetaChannelFromLocalFlags(flags)
  assert.deepEqual(adapter.handler.login(packets.get('live_login_s2c')), packets.get('live_login_c2s'))
  adapter.handler.play(packets.get('live_play_s2c'))
  assert.deepEqual(adapter.state().play.enabledNames, [...flags].filter(([, enabled]) => enabled).map(([name]) => name).sort())
  assert.deepEqual(encodeZetaPlayUpdate(flags), packets.get('live_play_c2s'))
  assert.deepEqual(decode(packets.get('bitset'), 'login'), {
    expectedHash: -137, expectedLength: 130, words: [0x8000000000000001n, 2n, 2n], enabled: [0, 63, 65, 129]
  })
})

test('schema mismatch, direction mismatch, tampering and malformed bitmap cannot produce a login response', () => {
  const { flags, packets } = originalProof()
  const source = packets.get('live_login_s2c')
  assert.throws(() => createZetaChannelFromLocalFlags(), /explicit local flag map/)
  assert.throws(() => createZetaChannelFromLocalFlags(new Map()).handler.login(source), /does not match/)
  assert.throws(() => decode(packets.get('live_login_c2s'), 'login'), /direction/)
  assert.throws(() => decode(source, 'play'), /phase/)
  assert.throws(() => decode(Buffer.concat([source, Buffer.from([0])]), 'login'), /trailing/)
  const outside = Buffer.from('620000000000000001010000000000000002', 'hex')
  assert.throws(() => decode(outside, 'login'), /outside/)
  outside[outside.length - 1] = 0
  assert.throws(() => decode(outside, 'login'), /trailing zero/)

  const baseline = new Map([...flags].map(([name, value]) => [name, !value]))
  const adapter = createZetaChannelFromLocalFlags(baseline)
  const reply = adapter.handler.login(source)
  assert.equal(reply[0], IDS.loginC2S)
  assert.notDeepEqual(reply, packets.get('live_login_c2s'))
  assert.deepEqual(reply.subarray(1), encodeZetaPlayUpdate(baseline).subarray(1))
  assert.throws(() => adapter.handler.login(source), /Repeated/)
  const passive = createZetaObserver()
  assert.deepEqual(passive.observe(source, 'login'), passive.state().login)
})
