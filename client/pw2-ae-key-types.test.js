'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { Reader } = require('./codecs')
const { makePw2ItemInventoryInstaller } = require('./addons/pw2-item-inventory')
const { makePw2FluidSessionWitness } = require('./pw2-fluid-session-witness')
const { makePw2AeKeyTypeInstaller, verifyPw2NativeAeKeys, PW2_AE_KEY_SPECIMENS } = require('./pw2-ae-key-types')

const authority = (item = '42', fluid = '15') =>
  Buffer.from('kind\tname\tid\nitem\tae2:i\t' + item + '\nfluid\tae2:f\t' + fluid + '\n')
const snapshot = () => ({ entries: new Map([['ae2:f', 15], ['ae2:i', 42]]), aliases: new Map(), overrides: new Map(), blocked: [] })
const digest = b => createHash('sha256').update(b).digest('hex')

test('exact AE2 key type names preserve boot-specific IDs independently of ordering and caller mutation', () => {
  const bytes = authority()
  const install = makePw2AeKeyTypeInstaller(bytes)
  const raw = snapshot()
  const view = install(raw)
  assert.ok(Object.isFrozen(view) && Object.isFrozen(view.getByName('ae2:i')))
  assert.equal(view.registry, 'ae2:keytypes')
  assert.equal(view.count, 2)
  assert.equal(view.getById(42), view.getByName('ae2:i'))
  assert.deepEqual(view.getByName('ae2:f'), { name: 'ae2:f', id: 15 })
  assert.equal(view.getByName('ae2:item'), undefined)
  assert.equal(view.getById(1), undefined)
  raw.entries.clear()
  bytes.fill(0)
  assert.equal(view.getByName('ae2:i').id, 42)
})

test('reject incomplete, duplicate, out-of-range, stale, remapped or mislabelled AE2 authority', () => {
  for (const invalid of [authority('15'), authority('042'), authority('128'), authority('42\r'),
    authority().subarray(0, -1), Buffer.from('kind\tname\tid\nitem\tae2:f\t42\nfluid\tae2:i\t15\n')]) {
    assert.throws(() => makePw2AeKeyTypeInstaller(invalid), /PW2 AE2/)
  }
  const install = makePw2AeKeyTypeInstaller(authority())
  for (const field of ['aliases', 'overrides', 'blocked']) {
    const raw = snapshot()
    if (field === 'blocked') raw.blocked.push(42)
    else raw[field].set('ae2:i', 'ae2:f')
    assert.throws(() => install(raw), /without remaps/)
  }
  const raw = snapshot()
  raw.entries.set('ae2:i', 78)
  assert.throws(() => install(raw), /disagrees/)
  raw.entries.delete('ae2:f')
  assert.throws(() => install(raw), /complete/)
  assert.throws(() => verifyPw2NativeAeKeys(Buffer.alloc(0), {}, install(snapshot()), {
    item: Object.freeze({ registry: 'minecraft:item' }), fluid: Object.freeze({ registry: 'minecraft:fluid' })
  }), /bound/)
})

const dir = process.env.OMNI_PW2_AE_KEY_DIR ?? process.env.OMNI_PW2_AE_KEYS_DIR
function original () {
  const read = name => readFileSync(join(dir, name))
  const readFrame = (i, expected) => {
    const { readSnapshot } = require('./fml3')
    const reader = new Reader(read('forge-registry-' + i + '.bin'))
    assert.equal(reader.count(3), 3)
    assert.equal(reader.resource(), expected)
    assert.equal(reader.bool(), true)
    return readSnapshot(reader)
  }
  const keyView = makePw2AeKeyTypeInstaller(read('ae-key-authority.tsv'))(readFrame(13, 'ae2:keytypes'))
  const item = makePw2ItemInventoryInstaller(read('item-authority.tsv'))(readFrame(4, 'minecraft:item'))
  const fluid = makePw2FluidSessionWitness(read('forge-registry-14.bin'), read('forge-registry-21.bin'),
    read('forge-fluid-relations.tsv'), read('forge-fluid-authority.tsv'))
  const manifest = read('ae-key-samples.tsv')
  const samples = Object.fromEntries(PW2_AE_KEY_SPECIMENS.map(name => [name, read(name)]))
  return { keyView, item, fluid, manifest, samples }
}

test('all five original tagless AEKey and GenericStack writers resolve the same boot item, fluid and type identities',
  { skip: !dir }, () => {
    const { keyView, item, fluid, manifest, samples } = original()
    const observed = verifyPw2NativeAeKeys(manifest, samples, keyView, { item, fluid })
    assert.equal(observed.length, 5)
    const r = Object.fromEntries(observed.map(x => [x.specimen, x]))
    assert.ok(Object.isFrozen(observed) && Object.isFrozen(r['ae-key-item.bin'].key.object))
    assert.deepEqual(r['ae-key-item.bin'].key, { kind: keyView.getByName('ae2:i'), object: item.getByName('minecraft:stone') })
    assert.deepEqual(r['ae-key-fluid.bin'].key, { kind: keyView.getByName('ae2:f'), object: fluid.getByName('minecraft:water') })
    assert.equal(r['ae-stack-item.bin'].amount, 300)
    assert.equal(r['ae-stack-fluid.bin'].amount, 1000)
    assert.equal(r['ae-stack-empty.bin'].amount, null)
    assert.equal(r['ae-stack-empty.bin'].key, null)
    samples['ae-key-item.bin'].fill(0)
    assert.equal(r['ae-key-item.bin'].key.object.name, 'minecraft:stone')
  })

test('native digest rebinding cannot bypass exact AE2 objects, absent tags, canonical VarInts or observed amounts',
  { skip: !dir }, () => {
    const { keyView, item, fluid, manifest, samples } = original()
    const clonedManifest = (name, body, change) => Buffer.from(manifest.toString('latin1').split('\n').map(line => {
      const fields = line.split('\t')
      if (fields[0] !== name) return line
      fields[6] = String(body.length)
      fields[7] = digest(body)
      if (change) change(fields)
      return fields.join('\t')
    }).join('\n'))
    const check = (name, data, error, change) => assert.throws(() => verifyPw2NativeAeKeys(
      clonedManifest(name, data, change), { ...samples, [name]: data }, keyView, { item, fluid }), error)
    const stone = samples['ae-key-item.bin']
    check('ae-key-item.bin', Buffer.concat([stone.subarray(0, -1), Buffer.of(10, 0, 0, 0)]), /NBT/)
    check('ae-key-item.bin', Buffer.concat([Buffer.of(stone[0] | 128, 0), stone.subarray(1)]), /VarInt/)
    check('ae-key-item.bin', Buffer.concat([Buffer.of(keyView.getByName('ae2:f').id), stone.subarray(1)]), /key type/)
    check('ae-key-item.bin', stone, /metadata/, fields => { fields[3] = 'minecraft:air' })
    check('ae-key-item.bin', stone, /object ID/, fields => { fields[4] = '2147483647' })
    const stack = samples['ae-stack-item.bin']
    check('ae-stack-item.bin', Buffer.concat([stack.subarray(0, -2), Buffer.of(0xac, 0x01)]), /stack amount/)
    check('ae-stack-empty.bin', Buffer.of(1), /presence/)
    check('ae-stack-empty.bin', Buffer.of(0, 0), /trailing/)
    assert.throws(() => verifyPw2NativeAeKeys(manifest, { ...samples, extra: Buffer.of(0) }, keyView, { item, fluid }), /all five/)
    assert.throws(() => verifyPw2NativeAeKeys(manifest, samples, { ...keyView }, { item, fluid }), /bound/)
    assert.throws(() => verifyPw2NativeAeKeys(manifest, samples, keyView, { item: { ...item }, fluid }), /bound/)
    assert.throws(() => verifyPw2NativeAeKeys(manifest, samples, keyView, { item, fluid: { ...fluid } }), /bound/)
  })
