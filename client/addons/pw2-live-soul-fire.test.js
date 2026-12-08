'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { str } = require('../codecs')
const { CHANNEL, VERSION, createPw2LiveSoulFireHandler: create } = require('./pw2-live-soul-fire')
const root = path.resolve(__dirname, '../..')
const frames = fs.readFileSync(path.join(root, 'tools/fixtures/pw2-soul-fire/golden.txt'), 'utf8')
  .trim().split('\n').slice(2).map(x => Buffer.from(x, 'hex'))
const never = new Proxy({}, { get () { assert.fail('receive-only handler accessed a client') } })
const idFrame = (id, name, body = Buffer.alloc(0)) => Buffer.concat([Buffer.of(id), str(name), body])
const vanilla = 'minecraft:soul'
const lumisene = 'supplementaries:lumisene'
const sample = 'probe:ember'

test('actual pack channel census contains only register and unregister; no direction asserted by registration', () => {
  const dir = path.join(root, 'evidence/fixtures')
  const rows = files => files.flatMap(f => fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/))
    .map(l => l.split('\t')).filter(c => c[0] === CHANNEL).map(c => c.slice(1))
  assert.deepEqual(rows(['pw2-native-channels.tsv']), [[VERSION, 'rejected', 'simple', '2']])
  assert.deepEqual(rows(fs.readdirSync(dir).filter(f => /^pw2-native-packets-\d+\.tsv$/.test(f))),
    ['Register', 'Unregister'].map((kind, i) => [String(i), String(i),
      'it.crystalnest.soul_fire_d.network.packet.' + kind + 'FirePacket', 'unspecified', 'true', 'true']))
})

test('stock writer/reader vectors mirror optional block fields; duplicate retains first until removal; no sends', () => {
  const h = create()
  assert.equal(h.getSize(), 2)
  assert.deepEqual(h.getDefinition(vanilla), { fireType: vanilla, damage: 2, invertHealAndHarm: false,
    sourceBlock: 'minecraft:soul_fire', campfireBlock: 'minecraft:soul_campfire' })
  assert.deepEqual(h.getDefinition(lumisene), { fireType: lumisene, damage: 1, invertHealAndHarm: false,
    sourceBlock: null, campfireBlock: null })
  assert.equal(h.getDefinition('minecraft:fire'), null)
  assert.equal(h.version, '1.20.1-4')
  const events = []
  const apply = b => assert.equal(h.play(b, never, (...e) => events.push(e)), undefined)
  for (let bits = 0; bits < 4; bits++) {
    apply(frames[bits])
    const value = h.getDefinition(sample)
    assert.ok(Object.isFrozen(value))
    assert.deepEqual(value, { fireType: sample, damage: -1.5, invertHealAndHarm: true,
      sourceBlock: bits & 1 ? 'probe:block/test_fire' : null, campfireBlock: bits & 2 ? 'probe:camp' : null })
    apply(frames[(bits + 1) % 4])
    assert.equal(h.getDefinition(sample), value)
    apply(frames[4])
    apply(frames[4])
    assert.equal(h.getDefinition(sample), null)
    assert.deepEqual(events.splice(0), [['register', true, 3], ['register', false, 3],
      ['unregister', true, 2], ['unregister', false, 2]].map(([kind, changed, count]) =>
      ['pw2_soul_fire_update', { kind, changed, count }]))
  }
})

test('malformed, oversize and truncated packets cannot change state; cap allows removal then reuse', () => {
  const h = create()
  const unsignedBody = Buffer.from('3f800000000000', 'hex')
  for (const f of frames) {
    for (let i = 0; i < f.length; i++) assert.throws(() => h.play(f.subarray(0, i), never))
    assert.throws(() => h.play(Buffer.concat([f, Buffer.of(0)]), never))
  }
  for (const f of [Buffer.of(2), Buffer.of(0x80, 0), Buffer.alloc(1551),
    idFrame(1, '\ufeff' + vanilla), idFrame(0, 'bad:a/b', unsignedBody), idFrame(0, sample, Buffer.from('7fc00000000000', 'hex')),
    idFrame(0, sample, Buffer.from('7f800000000000', 'hex')), idFrame(0, sample, Buffer.from('3f800000020000', 'hex')),
    idFrame(0, sample, Buffer.concat([Buffer.from('3f8000000001', 'hex'), str('\ufeff' + vanilla), Buffer.of(0)]))]) {
    assert.throws(() => h.play(f, never))
  }
  assert.equal(h.getSize(), 2)
  for (let i = 2; i < 4096; i++) h.play(idFrame(0, 't:' + i, unsignedBody), never)
  h.play(idFrame(0, lumisene, unsignedBody), never)
  assert.equal(h.getDefinition(lumisene).damage, 1)
  assert.throws(() => h.play(frames[0], never), /Too many/)
  assert.equal(h.getSize(), 4096)
  h.play(idFrame(1, lumisene), never)
  h.play(frames[0], never)
  assert.equal(h.getSize(), 4096)
})

test('disconnect clears both defaults and custom definitions; fresh connection reseeds only exact baseline', () => {
  const h = create()
  h.play(idFrame(1, vanilla), never)
  h.play(frames[3], never)
  h.disconnect()
  h.disconnect()
  assert.equal(h.getSize(), 0)
  assert.equal(h.getDefinition(lumisene), null)
  assert.throws(() => h.play(frames[3], never), /closed/)
  const next = create()
  assert.equal(next.getDefinition(vanilla).damage, 2)
  assert.equal(next.getDefinition(lumisene).damage, 1)
  assert.equal(next.getDefinition(sample), null)
  assert.deepEqual(Object.keys(next).sort(), ['disconnect', 'getDefinition', 'getSize', 'play', 'version'])
})
