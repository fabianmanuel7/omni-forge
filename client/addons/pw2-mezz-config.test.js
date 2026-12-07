'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { NATIVE_FILES, validatePw2MezzConfigIdentityFrame, verifyPw2MezzConfigNativeCapture,
  createPw2MezzConfigIdentitySession } = require('./pw2-mezz-config')

const DIRECTORY = process.env.OMNI_PW2_MEZZ_CONFIG_NATIVE_DIR
const sample = () => Object.fromEntries([
  ['mezz-id-zero.bin', Buffer.alloc(17)],
  ['mezz-id-order.bin', Buffer.concat([Buffer.of(0), Buffer.from(Array.from({ length: 16 }, (_, i) => i * 17))])],
  ['mezz-id-extremes.bin', Buffer.concat([Buffer.of(0, 128), Buffer.alloc(7), Buffer.of(127), Buffer.alloc(7, 255)])]
])
const manifest = samples => Buffer.from('channel\tversion\tid\tdirection\tfile\tbytes\tsha256\n' + Object.entries(samples)
  .map(([file, bytes]) => ['mezz_config:server_config', '2', '0', 'PLAY_TO_CLIENT', file, bytes.length,
    createHash('sha256').update(bytes).digest('hex')].join('\t'))
  .join('\n') + '\n')

test('MezzConfig v2 ID 0 strictly accepts exactly one UUID; ID 1 is not passed', () => {
  for (const packet of [Buffer.alloc(17), Buffer.concat([Buffer.of(0), Buffer.alloc(16, 255)])]) {
    assert.equal(validatePw2MezzConfigIdentityFrame(packet), undefined)
  }
  for (const bad of [null, Uint8Array.from(Buffer.alloc(17)), Buffer.alloc(0), Buffer.alloc(16),
    Buffer.alloc(18), Buffer.concat([Buffer.of(1), Buffer.alloc(16)]), Buffer.alloc(17, 128)]) {
    assert.throws(() => validatePw2MezzConfigIdentityFrame(bad))
  }
})

test('MezzConfig ID 0 records only presence, never logs, replies or survives disconnect', () => {
  const samples = sample()
  const proof = verifyPw2MezzConfigNativeCapture(manifest(samples), samples)
  assert.deepEqual(proof, { observedId: 0, samples: 3 })
  assert.throws(() => createPw2MezzConfigIdentitySession({ ...proof }))
  const a = createPw2MezzConfigIdentitySession(proof)
  const b = createPw2MezzConfigIdentitySession(proof)
  assert.equal(a.hasIdentity(), false)
  for (const input of [Buffer.alloc(17), Buffer.concat([Buffer.of(0), Buffer.alloc(16, 255)])]) {
    assert.equal(a.receive(input), undefined)
    assert.equal(a.hasIdentity(), true)
  }
  assert.equal(b.hasIdentity(), false)
  assert.throws(() => a.receive(Buffer.alloc(17, 1)))
  assert.equal(a.hasIdentity(), true)
  a.disconnect()
  assert.equal(a.hasIdentity(), false)
  assert.throws(() => a.receive(Buffer.alloc(17)), /closed/)
})

test('native MezzConfig evidence rejects mismatched manifest, nonfixture UUID, and wrong specimen census', () => {
  const samples = sample()
  const original = manifest(samples)
  const changed = { ...samples, 'mezz-id-order.bin': Buffer.concat([Buffer.of(0), Buffer.alloc(16, 255)]) }
  assert.throws(() => verifyPw2MezzConfigNativeCapture(manifest(changed), changed), /synthetic/)
  assert.throws(() => verifyPw2MezzConfigNativeCapture(original, { ...samples, other: Buffer.alloc(17) }))
  for (const cor of [Buffer.from(original.toString().replace('\t2\t', '\t3\t')),
    Buffer.from(original.toString().replace('PLAY_TO_CLIENT', 'LOGIN_TO_CLIENT')), Buffer.concat([original, Buffer.of(0)])]) {
    assert.throws(() => verifyPw2MezzConfigNativeCapture(cor, samples))
  }
})

test('registered stock MezzConfig writer and original reader agree on all three synthetic UUIDs', { skip: !DIRECTORY }, () => {
  const packets = Object.fromEntries(NATIVE_FILES.map(file => [file, readFileSync(join(DIRECTORY, file))]))
  const proof = verifyPw2MezzConfigNativeCapture(readFileSync(join(DIRECTORY, 'mezz-config-native-manifest.tsv')), packets)
  const inventory = readFileSync(join(DIRECTORY, 'channel-inventory.tsv'), 'utf8').split('\n')
  assert.ok(inventory.includes('mezz_config:server_config\t2\trejected\tsimple\t2'))
  const rows = readFileSync(join(DIRECTORY, 'channel-packets.tsv'), 'utf8').split('\n')
  assert.deepEqual(rows.filter(s => s.startsWith('mezz_config:server_config\t')), [
    'mezz_config:server_config\t0\t0\tnet.mezzdev.config.server.ServerIdentityPayload\tPLAY_TO_CLIENT\ttrue\ttrue',
    'mezz_config:server_config\t1\t1\tnet.mezzdev.config.server.ServerConfigSyncChunkPayload\tPLAY_TO_CLIENT\ttrue\ttrue'
  ])
  const session = createPw2MezzConfigIdentitySession(proof)
  for (const packet of Object.values(packets)) assert.equal(session.receive(packet), undefined)
  assert.equal(session.hasIdentity(), true)
  session.disconnect()
  assert.equal(session.hasIdentity(), false)
})
