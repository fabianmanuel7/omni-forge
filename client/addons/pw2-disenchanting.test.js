'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { NATIVE_FILES, decodePw2DisenchantingConfig, verifyPw2DisenchantingNativeCapture,
  createPw2DisenchantingConfigSession } = require('./pw2-disenchanting')

const DIRECTORY = process.env.OMNI_PW2_DISENCHANT_NATIVE_DIR
function caseFrame (mask, cost) {
  const packet = Buffer.alloc(9)
  packet[0] = 1
  for (let i = 0; i < 4; i++) packet[1 + i] = (mask & (1 << i)) === 0 ? 0 : 1
  packet.writeInt32BE(cost, 5)
  return packet
}

function samples () {
  return {
    'disenchanting-config-all-off.bin': Buffer.from('010000000000000000', 'hex'),
    'disenchanting-config-alternating.bin': Buffer.from('010100010080000000', 'hex'),
    'disenchanting-config-reverse.bin': Buffer.from('01000100017fffffff', 'hex'),
    'disenchanting-config-cross.bin': Buffer.from('010101000001020304', 'hex'),
    'disenchanting-config-stock.bin': caseFrame(9, 123)
  }
}

function manifest (packets) {
  return Buffer.from('channel\tversion\tid\tregisteredDirection\tsendDirection\tfile\tmask\texperienceCost\tbytes\tsha256\n' +
    Object.entries(packets).map(([file, b]) => ['disenchanting_table:disenchanting_table', 1, 1, 'unspecified', 'PLAY_TO_CLIENT',
      file, b[1] + b[2] * 2 + b[3] * 4 + b[4] * 8, b.readInt32BE(5), b.length,
      createHash('sha256').update(b).digest('hex')].join('\t')).join('\n') + '\n')
}

test('all 16 settings combinations decode in native order and costs preserve signed big-endian i32', () => {
  for (let mask = 0; mask < 16; mask++) {
    const cost = mask === 0 ? -2147483648 : mask === 15 ? 2147483647 : -16777216 + mask
    const config = decodePw2DisenchantingConfig(caseFrame(mask, cost))
    assert.deepEqual(Object.values(config), [Boolean(mask & 1), Boolean(mask & 2), Boolean(mask & 4), Boolean(mask & 8), cost])
    assert.ok(Object.isFrozen(config))
  }
})

test('rejects ID 2, extra/truncated bytes and noncanonical bit values', () => {
  const packet = samples()['disenchanting-config-cross.bin']
  for (const bad of [null, new Uint8Array(packet), packet.subarray(0, 8), Buffer.concat([packet, Buffer.of(0)]),
    Buffer.from(packet).fill(2, 0, 1), Buffer.from(packet).fill(2, 2, 3), Buffer.from(packet).fill(255, 4, 5)]) {
    assert.throws(() => decodePw2DisenchantingConfig(bad))
  }
})

test('passive copy is bounded and session-local, does not respond or change on bad input, then clears', () => {
  const specimens = samples()
  const proof = verifyPw2DisenchantingNativeCapture(manifest(specimens), specimens)
  assert.throws(() => createPw2DisenchantingConfigSession({ ...proof }))
  const session = createPw2DisenchantingConfigSession(proof)
  const other = createPw2DisenchantingConfigSession(proof)
  assert.equal(session.snapshot(), null)
  const packet = caseFrame(13, -3)
  assert.equal(session.receive(packet), undefined)
  packet.fill(0)
  assert.throws(() => session.receive(packet))
  assert.deepEqual(session.snapshot(), { automaticDisenchanting: true, resetsRepairCost: false,
    requiresExperience: true, usesPoints: true, experienceCost: -3 })
  assert.equal(other.snapshot(), null)
  session.disconnect()
  assert.equal(session.snapshot(), null)
  assert.throws(() => session.receive(caseFrame(1, 1)), /closed/)
})

test('native proof rejects wrong direction, registration, sample hash/values and census', () => {
  const packets = samples()
  const text = manifest(packets).toString()
  for (const changed of [text.replace('unspecified', 'PLAY_TO_CLIENT'), text.replace('PLAY_TO_CLIENT', 'LOGIN_TO_CLIENT'),
    text.replace('\t1\t1\t', '\t2\t1\t'), text.replace('\t9\t123\t9\t', '\t9\t124\t9\t'), text + '\n']) {
    assert.throws(() => verifyPw2DisenchantingNativeCapture(Buffer.from(changed), packets))
  }
  const changed = { ...packets, [NATIVE_FILES[1]]: caseFrame(4, -2147483648) }
  assert.throws(() => verifyPw2DisenchantingNativeCapture(manifest(changed), changed))
  assert.throws(() => verifyPw2DisenchantingNativeCapture(Buffer.from(text), { ...packets, spare: Buffer.alloc(9) }))
})

test('same-boot stock registration, original config writer/reader and detached JS state agree', { skip: !DIRECTORY }, () => {
  const receipts = readFileSync(join(DIRECTORY, 'disenchanting-native-manifest.tsv'))
  const packets = Object.fromEntries(NATIVE_FILES.map(file => [file, readFileSync(join(DIRECTORY, file))]))
  const verified = verifyPw2DisenchantingNativeCapture(receipts, packets)
  const inventory = readFileSync(join(DIRECTORY, 'channel-inventory.tsv'), 'utf8').split('\n')
  assert.ok(inventory.includes('disenchanting_table:disenchanting_table\t1\trejected\tsimple\t2'))
  const rows = readFileSync(join(DIRECTORY, 'channel-packets.tsv'), 'utf8').split('\n')
  const base = 'disenchanting_table:disenchanting_table\t'
  assert.deepEqual(rows.filter(s => s.startsWith(base)), [
    base + '1\t1\tforge.com.cursee.disenchanting_table.core.network.packet.ForgeConfigSyncS2CPacket\tunspecified\ttrue\ttrue',
    base + '2\t2\tforge.com.cursee.disenchanting_table.core.network.packet.ForgeItemSyncS2CPacket\tunspecified\ttrue\ttrue'
  ])
  const session = createPw2DisenchantingConfigSession(verified)
  for (const packet of Object.values(packets)) {
    assert.equal(session.receive(packet), undefined)
    assert.deepEqual(session.snapshot(), decodePw2DisenchantingConfig(packet))
  }
  session.disconnect()
  assert.equal(session.snapshot(), null)
})
