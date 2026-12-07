'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { join } = require('node:path')
const { list, str } = require('../codecs')
const { verifyPw2TierSortingCapture, createPw2TierSortingSession } = require('./pw2-tier-sorting')

const directory = process.env.OMNI_PW2_TIER_SORTING_DIR
const names = ['minecraft:wood', 'minecraft:gold', 'minecraft:stone', 'minecraft:iron', 'minecraft:diamond', 'minecraft:netherite', 'example:synthetic']
const payload = (items, id = 0) => Buffer.concat([Buffer.from([id]), list(items, str)])
function manifest (items, bytes) {
  const hash = createHash('sha256').update(bytes).digest('hex')
  return Buffer.from('channel\tversion\tid\tdirection\tcount\tbytes\tsha256\n' +
    'forge:tier_sorting\t1.0\t0\tPLAY_TO_CLIENT\t' + items.length + '\t' + bytes.length + '\t' + hash + '\n' + items.join('\n') + '\n')
}

test('PW2 tier projection accepts only the exact validated order; no global update or reply', () => {
  const packet = payload(names)
  const proof = verifyPw2TierSortingCapture(manifest(names, packet), packet)
  assert.ok(Object.isFrozen(proof))
  assert.ok(Object.isFrozen(proof.tiers))
  assert.throws(() => createPw2TierSortingSession({ ...proof }))
  const first = createPw2TierSortingSession(proof)
  const second = createPw2TierSortingSession(proof)
  assert.equal(first.receive(packet), undefined)
  const changed = [...names.slice(0, -2), names.at(-1), names.at(-2)]
  assert.throws(() => first.receive(payload(changed)))
  assert.deepEqual(first.snapshot(), names)
  assert.equal(second.snapshot(), null)
  first.reset()
  assert.equal(first.snapshot(), null)
})

test('PW2 tier proofs reject malformed framing, ambiguous counts, duplicate/invalid names and wrong manifest', () => {
  const packet = payload(names)
  const m = manifest(names, packet)
  for (const wrong of [packet.subarray(0, -1), Buffer.concat([packet, Buffer.from([0])]),
    payload(names, 1), payload([...names, names[0]]), payload(names.slice(0, 5)), payload([...names, 'wrong']),
    payload([...names, 'bad:' + 'x'.repeat(255)]), payload([...names, 'mod:té']),
    Buffer.concat([Buffer.from([0, 0x87, 0]), packet.subarray(2)]), Buffer.alloc(65537)]) {
    assert.throws(() => verifyPw2TierSortingCapture(m, wrong))
  }
  for (const wrong of [manifest(names.slice().reverse(), packet), Buffer.concat([m, Buffer.from('\n')]),
    Buffer.from(m.toString().replace('PLAY_TO_CLIENT', 'LOGIN_TO_CLIENT')), Buffer.from(m.toString().replace('1.0', '1.1'))]) {
    assert.throws(() => verifyPw2TierSortingCapture(wrong, packet))
  }
})

test('registered PW2 Forge writer, original reader/rewrite and actual stock tier order', { skip: !directory }, () => {
  const packet = readFileSync(join(directory, 'tier-sorting-native.bin'))
  const proof = verifyPw2TierSortingCapture(readFileSync(join(directory, 'tier-sorting-native.tsv')), packet)
  const reg = readFileSync(join(directory, 'channel-inventory.tsv'), 'utf8').split('\n')
  assert.ok(reg.includes('forge:tier_sorting\t1.0\trejected\tsimple\t1'))
  const rows = readFileSync(join(directory, 'channel-packets.tsv'), 'utf8').split('\n')
  assert.deepEqual(rows.filter(s => s.startsWith('forge:tier_sorting\t')),
    ['forge:tier_sorting\t0\t0\tnet.minecraftforge.common.TierSortingRegistry$SyncPacket\tPLAY_TO_CLIENT\ttrue\ttrue'])
  const session = createPw2TierSortingSession(proof)
  assert.equal(session.receive(packet), undefined)
  assert.deepEqual(session.snapshot(), proof.tiers)
  assert.ok(proof.tiers.length >= 6)
})
