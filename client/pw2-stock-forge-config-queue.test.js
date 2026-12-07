'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { integer, str } = require('./codecs')
const { configs } = require('../evidence/fixtures/pw2-stock-login-requirements.json')
const { PW2_CONFIG_QUEUE_COUNT, PW2_CONFIG_QUEUE_FIRST, PW2_CONFIG_QUEUE_MAX_AUTHORITY,
  PW2_CONFIG_QUEUE_MAX_SUMMARY, PW2_CONFIG_QUEUE_MAX_BODIES, verifyPw2StockForgeConfigQueue } = require('./pw2-stock-forge-config-queue')

const NAMES = configs.map(row => row.name)
const FRAME_HEADER = 'queueIndex\tname\tbodyBytes\tconfigBytes\tbodySha256\tconfigSha256\n'
const SUMMARY_HEADER = 'frames\tbodyBytes\tconfigBytes\torderedRowsSha256\n'
const forge = Buffer.from(`[server]
removeErroringBlockEntities = false
removeErroringEntities = false
fullBoundingBoxLadders = false
advertiseDedicatedServerToLan = false
useItemWithDurationZero = false
zombieBaseSummonChance = 0.1
zombieBabyChance = 0.05
permissionHandler = "forge:default_handler"
`)
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const packet = (name, toml) => Buffer.concat([integer(4), str(name), integer(toml.length), toml])

function boot (order = NAMES, alterContent = (_name, toml) => toml, alterPacket = (_name, p) => p) {
  let rows = ''
  let tomlSize = 0
  const offsets = []
  let start = 0
  const bodies = Buffer.concat(order.map((name, i) => {
    const toml = alterContent(name, name === 'forge-server.toml' ? forge : Buffer.from(
      `[category]
enabled = true
rate = ${i}
labels = ["café", "fixtures"]
`))
    const body = alterPacket(name, packet(name, toml))
    offsets.push(start)
    start += body.length
    tomlSize += toml.length
    rows += [i + PW2_CONFIG_QUEUE_FIRST, name, body.length, toml.length, hash(body), hash(toml)].join('\t') + '\n'
    return body
  }))
  const authority = Buffer.from(FRAME_HEADER + rows)
  const summary = Buffer.from(SUMMARY_HEADER + [order.length, bodies.length, tomlSize, hash(rows)].join('\t') + '\n')
  return { authority, summary, bodies, offsets }
}

function verify (evidence) { return verifyPw2StockForgeConfigQueue(evidence.authority, evidence.summary, evidence.bodies) }

test('accepts 36 exact same-boot config frames with a bounded shape-only receipt and no applied state', () => {
  for (const order of [NAMES, NAMES.toReversed()]) {
    const f = boot(order)
    const result = verify(f)
    assert.equal(result.frames, 36)
    assert.equal(result.bodyBytes, f.bodies.length)
    assert.equal(result.applied, false)
    assert.deepEqual(result.receipts.map(row => row.name), order)
    assert.equal(result.receipts[0].queueIndex, 32)
    assert.equal(result.receipts[35].queueIndex, 67)
    assert.ok(Object.isFrozen(result.receipts) && Object.isFrozen(result.receipts[0].shape))
    assert.deepEqual(result.receipts.find(x => x.name === 'forge-server.toml').shape,
      { tables: 2, arrays: 0, scalars: 8, maxDepth: 2 })
    assert.deepEqual(result.receipts[0].shape, { tables: 2, arrays: 1, scalars: 4, maxDepth: 3 })
    const serialized = JSON.stringify(result)
    assert.ok(!serialized.includes('permissionHandler') && !serialized.includes('café') && !serialized.includes('default_handler'))
    assert.equal(typeof result.receipts[0].body, 'undefined')
  }
})

test('rejects a missing or duplicate config, unknown names and out-of-order bodies or rows', () => {
  assert.throws(() => verify(boot(NAMES.slice(1))), /row count/)
  const dup = [...NAMES]
  dup[1] = dup[0]
  assert.throws(() => verify(boot(dup)), /manifest row/)
  const unknown = [...NAMES]
  unknown[0] = 'unknown-server.toml'
  assert.throws(() => verify(boot(unknown)), /manifest row/)
  unknown[0] = '../' + NAMES[0]
  assert.throws(() => verify(boot(unknown)), /manifest row/)
  const f = boot()
  const [, b, c] = f.offsets
  const swapped = Buffer.concat([f.bodies.subarray(b, c), f.bodies.subarray(0, b), f.bodies.subarray(c)])
  assert.throws(() => verify({ ...f, bodies: swapped }), /frame name\/order/)
  const rows = f.authority.toString().split('\n')
  ;[rows[1], rows[2]] = [rows[2], rows[1]]
  assert.throws(() => verify({ ...f, authority: Buffer.from(rows.join('\n')) }), /manifest row/)
})

test('rejects wrong hashes, canonical framing violations and invalid TOML even with rebuilt evidence', () => {
  const f = boot()
  const wrong = Buffer.from(f.bodies)
  wrong[f.offsets[1] - 2] ^= 1
  assert.throws(() => verify({ ...f, bodies: wrong }), /differ from original/)
  assert.throws(() => verify({ ...f, bodies: f.bodies.subarray(0, -1) }), /truncated/i)
  assert.throws(() => verify({ ...f, bodies: Buffer.concat([f.bodies, Buffer.of(0)]) }), /trailing/)
  assert.throws(() => verify({ ...f, summary: Buffer.from(f.summary.toString().replace('36\t', '35\t')) }), /summary differs/)
  const invalidPacket = change => boot(NAMES, undefined, (name, p) => name === NAMES[0] ? change(p) : p)
  assert.throws(() => verify(invalidPacket(p => Buffer.concat([Buffer.of(0x84, 0), p.subarray(1)]))), /VarInt/)
  assert.throws(() => verify(invalidPacket(p => Buffer.concat([Buffer.of(5), p.subarray(1)]))), /Not a stock/)
  assert.throws(() => verify(invalidPacket(p => Buffer.concat([p, Buffer.of(0)]))), /trailing/)
  const invalidToml = contents => boot(NAMES, (name, p) => name === NAMES[0] ? contents : p)
  for (const contents of [
    Buffer.from('secret@example.invalid = "demo"\nunterminated = "oops'),
    Buffer.from('a = 1\na = 2\n'),
    Buffer.from([97, 61, 34, 0xc0, 0xaf, 34]),
    Buffer.from('\uFEFFa = 1\n'),
    Buffer.from('deep = ' + '['.repeat(33) + '0' + ']'.repeat(33))
  ]) assert.throws(() => verify(invalidToml(contents)), err =>
    /Invalid or unsupported stock PW2 TOML/.test(err.message) && !err.message.includes('secret@example.invalid'))
  assert.throws(() => verify(boot(NAMES, (name, p) => name === 'forge-server.toml' ? Buffer.from('[server]\nunknown = 0\n') : p)),
    /Invalid or unsupported stock PW2 TOML: forge-server/)
})

function readLocal (root, name, cap) {
  const path = join(root, name)
  const s = statSync(path)
  assert.ok(s.isFile() && s.size > 0 && s.size <= cap, name)
  return readFileSync(path)
}

const capture = process.env.OMNI_PW2_FORGE_CONFIG_QUEUE_DIR
test('all 36 original Forge config messages parse independently without applying any setting', { skip: !capture }, () => {
  const result = verifyPw2StockForgeConfigQueue(
    readLocal(capture, 'forge-config-queue.tsv', PW2_CONFIG_QUEUE_MAX_AUTHORITY),
    readLocal(capture, 'forge-config-queue-summary.tsv', PW2_CONFIG_QUEUE_MAX_SUMMARY),
    readLocal(capture, 'forge-config-queue-data.bin', PW2_CONFIG_QUEUE_MAX_BODIES))
  assert.equal(result.frames, PW2_CONFIG_QUEUE_COUNT)
  assert.equal(result.applied, false)
  assert.ok(result.configBytes > 0 && result.bodyBytes > result.configBytes)
  assert.deepEqual(new Set(result.receipts.map(x => x.name)), new Set(NAMES))
})
