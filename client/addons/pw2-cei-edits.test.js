'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { inventory } = require('../../evidence/prehistoric-world-2-9.3.0.json')
const { CHANNEL, VERSION, MAX_TAG_BYTES, createPw2CeiSampleCodec } = require('./pw2-cei-edits')

function makeView (rows = [[300, 'create:andesite_alloy'], [8, 'minecraft:iron_pickaxe']]) {
  const byId = new Map(rows.map(([id, name]) => [id, { id, name }]))
  const byName = new Map([...byId.values()].map(r => [r.name, r]))
  return { registry: 'minecraft:item', getById: id => byId.get(id), getByName: k => byName.get(k) }
}
const readTsv = name => readFileSync(join(__dirname, '../../evidence/fixtures', name), 'ascii').split('\n').map(s => s.split('\t'))

test('CEI exact pack registers two serverbound messages, not a client receiver', () => {
  assert.deepEqual(inventory.channels.filter(row => row[0] === CHANNEL), [[CHANNEL, VERSION, false]])
  assert.deepEqual(readTsv('pw2-native-channels.tsv').filter(row => row[0] === CHANNEL),
    [[CHANNEL, VERSION, 'rejected', 'simple', '2']])
  const names = ['EnchantingGuideEditPacket', 'BlazeEnchanterEditPacket']
  const base = 'plus.dragons.createenchantmentindustry.content.contraptions.enchanting.enchanter.'
  assert.deepEqual([0, 1, 2, 3].flatMap(i => readTsv('pw2-native-packets-' + i + '.tsv')).filter(row => row[0] === CHANNEL),
    names.map((name, i) => [CHANNEL, String(i), String(i), base + name, 'PLAY_TO_SERVER', 'true', 'true']))
})

test('typed, detached CEI samples re-encode independently and bind to their own connection table', () => {
  const view = makeView()
  const codec = createPw2CeiSampleCodec(view)
  const guide = Buffer.from('007fffffff01ac020300', 'hex')
  const g = codec.decode(guide)
  assert.deepEqual(g, { id: 0, type: 'enchanting-guide-edit', index: 2147483647,
    stack: { id: 300, name: 'create:andesite_alloy', count: 3, shareTagBytes: 0 }, position: null })
  assert.deepEqual(codec.encode(g), guide)
  let b = Buffer.from('01800000000108010a000003000644616d6167650000000400ffffffffffffefff', 'hex')
  const original = Buffer.from(b)
  const e = codec.decode(b)
  assert.equal(e.type, 'blaze-enchanter-edit'); assert.equal(e.index, -2147483648)
  assert.deepEqual(e.position, { x: -1, y: -1, z: -2 }); assert.ok(e.stack.shareTagBytes > 0)
  assert.ok([e, e.stack, e.position].every(Object.isFrozen))
  b.fill(0)
  assert.deepEqual(codec.encode(e), original)
  assert.throws(() => codec.encode({ ...e }), /Unbound/)
  assert.throws(() => createPw2CeiSampleCodec(view).encode(e), /Unbound/)
  assert.deepEqual(codec.decode(Buffer.from('000000000000', 'hex')).stack, null)
  assert.deepEqual(codec.decode(Buffer.from('0100000000007fffffdffffff7ff', 'hex')).position,
    { x: 33554431, y: 2047, z: 33554431 })
})

test('CEI rejects excess bytes, malformed slots, invalid registry lookup, or any unknown discriminator', () => {
  const codec = createPw2CeiSampleCodec(makeView())
  const good = Buffer.from('0100000000000000000000000000', 'hex')
  for (let i = 0; i < good.length; ++i) assert.throws(() => codec.decode(good.subarray(0, i)))
  for (const hex of ['020000000000', '80000000000000', '000000000000ff', '000000000002', '000000000001ac82000300',
    '000000000001ac020000', '000000000001090100', '00000000000108010a00017800', '000000000001080101']) {
    assert.throws(() => codec.decode(Buffer.from(hex, 'hex')))
  }
  assert.throws(() => codec.decode(Buffer.alloc(MAX_TAG_BYTES + 32)), /length/)
  assert.throws(() => createPw2CeiSampleCodec({}), /registry/)
  const frame = Buffer.from('000000000001080100', 'hex')
  assert.throws(() => createPw2CeiSampleCodec(makeView([[8, 'minecraft:air']])).decode(frame), /identity/)
  const view = makeView()
  view.getByName = () => ({ id: 1234 })
  assert.throws(() => createPw2CeiSampleCodec(view).decode(frame), /identity/)
})

function checkNativeCases (bytes, itemView) {
  assert.ok(bytes.length <= 4096 && bytes.length > 0)
  const lines = bytes.toString('ascii').trimEnd().split('\n')
  assert.equal(lines.shift(), 'case\titem\tid\tcount\tframeHex')
  const cases = lines.map(s => s.split('\t'))
  assert.deepEqual(cases.map(c => c[0]), ['guide-empty', 'guide-alloy', 'blaze-empty', 'blaze-tool'])
  const codec = createPw2CeiSampleCodec(itemView ?? makeView(cases.filter(c => c[1] !== '-').map(c => [+c[2], c[1]])))
  const specs = [[0, 0, '-', 0, null], [0, 1, 'create:andesite_alloy', 3, null],
    [1, 0, '-', 0, { x: -2, y: 64, z: 3 }], [1, 1, 'minecraft:iron_pickaxe', 1, { x: 7, y: -1, z: -8 }]]
  cases.forEach(([label, item, id, count, hex], i) => {
    assert.equal(item, specs[i][2]); assert.equal(+count, specs[i][3])
    const raw = Buffer.from(hex, 'hex')
    assert.equal(raw.toString('hex'), hex)
    const v = codec.decode(raw)
    assert.deepEqual([v.id, v.index, v.stack?.name ?? '-', v.stack?.count ?? 0, v.position], specs[i])
    assert.equal(v.stack?.id ?? -1, +id); assert.equal(v.stack?.count ?? 0, +count)
    assert.equal(v.stack?.shareTagBytes > 0, label === 'blaze-tool')
    assert.deepEqual(codec.encode(v), raw)
  })
}

test('replay the four published original CEI writer/reader samples without a server', () => {
  checkNativeCases(readFileSync(join(__dirname, '../../evidence/fixtures/pw2-cei-edit-native-samples.tsv')))
})

const dir = process.env.OMNI_PW2_CEI_SAMPLE_DIR
test('repeat against a newly booted original Forge writer/reader', { skip: !dir }, () => {
  checkNativeCases(readFileSync(join(dir, 'cei-edit-samples.tsv')))
})

test('same-boot CEI item IDs agree with the independent original Forge item snapshot', {
  skip: process.env.OMNI_PW2_CEI_VERIFY_ITEM_FRAME !== '1'
}, () => {
  assert.ok(dir, 'Set OMNI_PW2_CEI_SAMPLE_DIR to the combined CEI + registry-frame capture')
  const { Reader } = require('../codecs')
  const { readSnapshot } = require('../fml3')
  const { installPw2LiveItems } = require('./pw2-item-inventory')
  const r = new Reader(readFileSync(join(dir, 'forge-registry-4.bin')))
  assert.equal(r.count(255), 3)
  assert.equal(r.resource(), 'minecraft:item')
  assert.equal(r.bool(), true)
  const view = installPw2LiveItems(readSnapshot(r))
  assert.equal(view.count, 17064)
  checkNativeCases(readFileSync(join(dir, 'cei-edit-samples.tsv')), view)
})
