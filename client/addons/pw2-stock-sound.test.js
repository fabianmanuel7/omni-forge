'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer, str } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { createPw2SnapshotBatch } = require('./pw2-snapshot-batch')
const { SOUND_EVENT, SOUND_EVENT_ROWS, projectPw2SoundEvents, decodePw2StockSound } = require('./pw2-stock-sound')

const registered = 'create:cardboard_bonk'
const inline = 'omniforge:synthetic_sound'
const seed = 0x0102030405060708n
const values = { source: 'block', volume: 0.75, pitch: 1.25, seed }
const floats = (volume, pitch, seedValue = seed) => {
  const b = Buffer.alloc(16)
  b.writeFloatBE(volume, 0)
  b.writeFloatBE(pitch, 4)
  b.writeBigInt64BE(seedValue, 8)
  return b
}
const xyz = Buffer.alloc(12)
xyz.writeInt32BE(10, 0)
xyz.writeInt32BE(516, 4)
xyz.writeInt32BE(-22, 8)
const pos = { x: 1.25, y: 64.5, z: -2.75 }
const specialEntity = 4242
const frame = (holder, origin, tail = floats(values.volume, values.pitch), source = Buffer.of(4)) =>
  Buffer.concat([holder, source, origin, tail])
const range = Buffer.alloc(4)
range.writeFloatBE(12.5)
const direct = (name = inline, fixed = Buffer.concat([Buffer.of(1), range])) =>
  Buffer.concat([Buffer.of(0), str(name), fixed])

function mockSound (id) {
  const entries = new Map(Array.from({ length: SOUND_EVENT_ROWS - 1 }, (_, i) => ['test:s' + i, i + 1]))
  entries.set(registered, id)
  return { entries, aliases: new Map(), overrides: new Map(), blocked: [] }
}

test('native sound projection is detached and supports session-specific dense and sparse IDs', () => {
  for (const id of [0, 27555, 0x7ffffffe]) {
    const snapshot = mockSound(id)
    const view = projectPw2SoundEvents(snapshot)
    snapshot.entries.clear()
    assert.ok(Object.isFrozen(view))
    assert.equal(view.registry, SOUND_EVENT)
    assert.equal(view.count, SOUND_EVENT_ROWS)
    assert.deepEqual(view.getByName(registered), { id, name: registered })
    assert.deepEqual(view.getById(id), { id, name: registered })
    assert.equal(view.getById(-1), undefined)
    assert.equal(view.getById(id + 1.25), undefined)
    assert.equal(view.getByName('unmapped:sound'), undefined)

    const holder = integer(id + 1)
    const sound = { kind: 'registered', name: registered, id }
    assert.deepEqual(decodePw2StockSound(frame(holder, xyz), 'position', view),
      { kind: 'position', sound, ...pos, ...values })
    assert.deepEqual(decodePw2StockSound(frame(holder, integer(specialEntity)), 'entity', view),
      { kind: 'entity', sound, entityId: specialEntity, ...values })
  }
  // The same holder number is resolved through the supplied boot, not any
  // baked-in ID or name from a prior attempt.
  const previous = projectPw2SoundEvents(mockSound(0))
  const next = projectPw2SoundEvents(mockSound(27555))
  assert.notEqual(previous.getByName(registered).id, next.getByName(registered).id)
  assert.throws(() => decodePw2StockSound(frame(integer(1), xyz), 'position', next), /Unknown/)
  assert.throws(() => decodePw2StockSound(frame(integer(1), xyz), 'position', { ...previous }), /same-boot/)
})

test('direct holder does not pretend to be a registry entry or consume its adjacent fields', () => {
  const view = projectPw2SoundEvents(mockSound(0))
  for (const [holder, fixedRange] of [[direct(), 12.5], [direct(inline, Buffer.of(0)), null]]) {
    const sound = { kind: 'inline', name: inline, fixedRange }
    const out = decodePw2StockSound(frame(holder, xyz), 'position', view)
    assert.deepEqual(out, { kind: 'position', sound, ...pos, ...values })
    assert.ok(Object.isFrozen(out) && Object.isFrozen(out.sound))
    assert.deepEqual(decodePw2StockSound(frame(holder, Buffer.from('ffffffff0f', 'hex'),
      floats(values.volume, values.pitch, -seed)), 'entity', view),
      { kind: 'entity', sound, entityId: -1, ...values, seed: -seed })
  }
})

test('sound projector fails closed on aliases, duplicate IDs, counts or noncanonical names', () => {
  const snap = () => mockSound(0)
  assert.throws(() => projectPw2SoundEvents({ ...snap(), aliases: new Map([['a:b', registered]]) }), /remapping/)
  assert.throws(() => projectPw2SoundEvents({ ...snap(), overrides: new Map([['a:b', 'a']]) }), /remapping/)
  assert.throws(() => projectPw2SoundEvents({ ...snap(), blocked: [7] }), /remapping/)
  assert.throws(() => projectPw2SoundEvents(mockSound(1)), /Duplicate/)
  assert.throws(() => projectPw2SoundEvents(mockSound(0x7fffffff)), /invalid/)
  const bad = snap()
  bad.entries.delete(registered)
  assert.throws(() => projectPw2SoundEvents(bad), /layout/)
  bad.entries.set('test:sound\n', 0)
  assert.throws(() => projectPw2SoundEvents(bad), /resource/)
})

test('stock sound body requires canonical bounded holders, category, floats and complete origin', () => {
  const view = projectPw2SoundEvents(mockSound(0))
  const good = frame(direct(), xyz)
  const decode = b => decodePw2StockSound(b, 'position', view)
  const badRange = Buffer.alloc(4)
  badRange.writeFloatBE(Infinity)
  for (let end = 0; end < good.length; ++end) assert.throws(() => decode(good.subarray(0, end)))
  for (const [bad, pattern] of [
    [Buffer.concat([good, Buffer.alloc(1)]), /trailing/],
    [frame(integer(12000), xyz), /Unknown/],
    [frame(Buffer.of(129, 0), xyz), /VarInt/],
    [frame(direct('bad:name\n'), xyz), /resource/],
    [frame(direct('\uFEFFbad:name'), xyz), /resource/],
    [frame(direct(inline, Buffer.of(2)), xyz), /boolean/],
    [frame(direct(inline, Buffer.concat([Buffer.of(1), badRange])), xyz), /range/],
    [frame(direct(), xyz, undefined, integer(10)), /VarInt/],
    [frame(direct(), xyz, floats(NaN, 1)), /volume/],
    [frame(direct(), xyz, floats(1, Infinity)), /pitch/],
    [Buffer.alloc(577), /Oversized/]
  ]) {
    assert.throws(() => decode(bad), pattern)
  }
  assert.throws(() => decodePw2StockSound(good, 'stop', view), /Unknown PW2 sound packet kind/)
})

function boundedFile (dir, name, max) {
  const file = join(dir, name)
  const stats = statSync(file)
  assert.ok(stats.isFile() && stats.size > 0 && stats.size <= max, name)
  return readFileSync(file)
}

const capture = process.env.OMNI_PW2_STOCK_SOUND_DIR
test('both exact original sound writers preserve the two holder modes and resolve the same-boot snapshot', { skip: !capture }, () => {
  const order = []
  let nativeId
  for (let i = 1; i <= 28; i++) {
    const r = new Reader(boundedFile(capture, 'forge-registry-' + i + '.bin', 1024 * 1024))
    assert.equal(r.count(), 3)
    const name = r.resource()
    order.push(name)
    if (name === SOUND_EVENT) {
      assert.equal(r.bool(), true)
      const snapshot = readSnapshot(r)
      assert.equal(snapshot.entries.size, SOUND_EVENT_ROWS)
      nativeId = snapshot.entries.get(registered)
    }
  }
  assert.ok(Number.isSafeInteger(nativeId) && nativeId >= 0)
  const tx = createPw2SnapshotBatch(order)
  for (let i = 1; i <= 28; i++) tx.stage(boundedFile(capture, 'forge-registry-' + i + '.bin', 1024 * 1024))
  const state = tx.finish()
  assert.equal(state.playAdmissionVerified, false)
  const view = state.getProjection(SOUND_EVENT)
  const [tsvHeader, ...tsvRows] = boundedFile(capture, 'stock-sound.tsv', 4096).toString('ascii').trimEnd().split('\n')
  assert.equal(tsvHeader, 'file\tmode\tholder\tname\tregistryId\twireHolder\tbodyBytes')
  assert.equal(tsvRows.length, 4)
  const expectedRows = new Set(tsvRows)
  for (const kind of ['position', 'entity']) {
    for (const variant of ['registered', 'inline']) {
      const file = 'stock-sound-' + kind + '-' + variant + '.bin'
      const bytes = boundedFile(capture, file, 576)
      const expectedOrigin = kind === 'position' ? pos : { entityId: specialEntity }
      const expectedSound = variant === 'registered'
        ? { kind: 'registered', name: registered, id: nativeId }
        : { kind: 'inline', name: inline, fixedRange: 12.5 }
      assert.deepEqual(decodePw2StockSound(bytes, kind, view), { kind, sound: expectedSound, ...expectedOrigin, ...values })
      const wireHolder = variant === 'registered' ? nativeId + 1 : 0
      assert.equal(new Reader(bytes).count(0x7fffffff), wireHolder)
      assert.equal(expectedRows.delete([file, kind, variant, expectedSound.name,
        variant === 'registered' ? nativeId : -1, wireHolder, bytes.length].join('\t')), true)
      for (let i = 0; i < bytes.length; i++) assert.throws(() => decodePw2StockSound(bytes.subarray(0, i), kind, view))
    }
  }
  assert.equal(expectedRows.size, 0)
})
