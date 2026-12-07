'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { integer } = require('../codecs')
const { FILES, validatePw2MezzChunk, verifyPw2MezzChunkCapture, createPw2MezzChunkObserver } = require('./pw2-mezz-chunks')

const DIRECTORY = process.env.OMNI_PW2_MEZZ_CHUNKS_NATIVE_DIR
const NAMES = ['enableCheatModeForOp', 'enableCheatModeForCreative', 'enableCheatModeForGive']
const header = 'channel\tversion\tid\tdirection\tmod\tschema\tcategory\tfields\tfile\tbytes\tsha256\n'
const n = i => { const x = Buffer.alloc(4); x.writeInt32BE(i); return x }
function string (value) { const b = Buffer.from(value); return Buffer.concat([n(b.length), b]) }
function packet (sample, mutate = () => {}, changeHeader = () => {}) {
  const data = { mod: 'jei', file: 'jei-server.ini', rows: NAMES.map((name, i) => ['permissions', name, String((sample + i) % 2 === 0)]) }
  mutate(data)
  const body = Buffer.concat([string(data.mod), string(data.file), n(data.rows.length), ...data.rows.flatMap(row => row.map(string))])
  const h = Buffer.alloc(25)
  h.write('MZCF', 0)
  h[4] = 1
  h.writeBigInt64BE(sample === 0 ? 1n : 0x7fffffffffffffffn, 5)
  h.writeInt32BE(1, 17)
  h.writeInt32BE(body.length, 21)
  changeHeader(h)
  return Buffer.concat([Buffer.of(1), integer(h.length + body.length), h, body])
}

const specimens = Object.fromEntries(FILES.map((file, i) => [file, packet(i)]))
function manifest (samples) {
  return Buffer.from(header + FILES.map(f => ['mezz_config:server_config', '2', '1', 'PLAY_TO_CLIENT', 'jei',
    'jei-server.ini', 'permissions', NAMES.join(','), f, samples[f].length,
    createHash('sha256').update(samples[f]).digest('hex')].join('\t')).join('\n') + '\n')
}

test('single stock schema reader validates exact schema and bounded booleans, regardless of row order', () => {
  assert.equal(validatePw2MezzChunk(specimens[FILES[0]]), undefined)
  assert.equal(validatePw2MezzChunk(specimens[FILES[1]]), undefined)
  assert.equal(validatePw2MezzChunk(packet(0, x => x.rows.reverse())), undefined)
  for (const bad of [
    packet(0, x => { x.mod = 'other' }), packet(0, x => { x.file = '../jei-server.ini' }),
    packet(0, x => { x.rows.pop() }), packet(0, x => { x.rows[1] = x.rows[0] }),
    packet(0, x => { x.rows[1][1] = 'not_a_field' }), packet(0, x => { x.rows[0][0] = 'foreign' }),
    packet(0, x => { x.rows[1][2] = 'TRUE' }), packet(0, x => { x.rows[1][2] = Buffer.of(255) }),
    packet(0, x => { x.rows[1][2] = 'x'.repeat(150) })
  ]) assert.throws(() => validatePw2MezzChunk(bad))
})

test('wrong discriminator, forged header, multiple chunks, truncated and trailing frames reject', () => {
  const base = specimens[FILES[0]]
  for (const bad of [
    Buffer.concat([Buffer.of(0), base.subarray(1)]), Buffer.alloc(260), base.subarray(0, -1),
    Buffer.concat([base, Buffer.of(0)]), packet(0, undefined, h => { h[0] = 0 }),
    packet(0, undefined, h => { h[4] = 2 }), packet(0, undefined, h => h.writeBigInt64BE(0n, 5)),
    packet(0, undefined, h => h.writeBigInt64BE(-1n, 5)), packet(0, undefined, h => h.writeInt32BE(1, 13)),
    packet(0, undefined, h => h.writeInt32BE(2, 17)), packet(0, undefined, h => h.writeInt32BE(99, 21))
  ]) assert.throws(() => validatePw2MezzChunk(bad))
})

test('native validator requires the complete manifest, correct namespace/direction and synthetic values', () => {
  const native = manifest(specimens)
  assert.throws(() => verifyPw2MezzChunkCapture(native, { ...specimens, extra: Buffer.alloc(0) }))
  assert.throws(() => verifyPw2MezzChunkCapture(native, { [FILES[0]]: specimens[FILES[0]] }))
  for (const bad of [native.subarray(0, -1), Buffer.from(native.toString().replace('PLAY_TO_CLIENT', 'LOGIN_TO_CLIENT')),
    Buffer.from(native.toString().replace('jei-server.ini', 'other.ini')), Buffer.alloc(4097)]) {
    assert.throws(() => verifyPw2MezzChunkCapture(bad, specimens))
  }
  const changed = { ...specimens, [FILES[0]]: packet(0, x => { x.rows[2][2] = 'false' }) }
  assert.throws(() => verifyPw2MezzChunkCapture(manifest(changed), changed), /synthetic/)
})

test('exact observer remembers only snapshot presence, never replies and clears at disconnect', () => {
  const p = verifyPw2MezzChunkCapture(manifest(specimens), specimens)
  assert.throws(() => createPw2MezzChunkObserver({ ...p }), /Native MezzConfig/)
  const a = createPw2MezzChunkObserver(p)
  const b = createPw2MezzChunkObserver(p)
  assert.equal(a.hasSnapshot(), false)
  assert.throws(() => a.observe(Buffer.alloc(0)))
  assert.equal(a.hasSnapshot(), false)
  assert.equal(a.observe(specimens[FILES[0]]), undefined)
  assert.equal(a.hasSnapshot(), true)
  assert.equal(a.observe(specimens[FILES[1]]), undefined)
  assert.equal(b.hasSnapshot(), false)
  a.disconnect()
  assert.equal(a.hasSnapshot(), false)
  assert.throws(() => a.observe(specimens[FILES[0]]), /closed/)
})

test('server census, original MezzConfig codec and original Forge PLAY binding match the same boot', { skip: !DIRECTORY }, () => {
  const read = f => readFileSync(join(DIRECTORY, f))
  const samples = Object.fromEntries(FILES.map(f => [f, read(f)]))
  assert.deepEqual(samples, specimens)
  assert.deepEqual(verifyPw2MezzChunkCapture(read('mezz-chunks-native-manifest.tsv'), samples), {
    channel: 'mezz_config:server_config', version: '2', discriminator: 1, schemaCount: 1, fields: 3
  })
  assert.ok(read('channel-inventory.tsv').toString().split('\n').includes('mezz_config:server_config\t2\trejected\tsimple\t2'))
  assert.ok(read('channel-packets.tsv').toString().split('\n')
    .includes('mezz_config:server_config\t1\t1\tnet.mezzdev.config.server.ServerConfigSyncChunkPayload\tPLAY_TO_CLIENT\ttrue\ttrue'))
})
