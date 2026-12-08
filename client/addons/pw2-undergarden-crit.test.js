'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { observePw2UndergardenCrit: observe } = require('./pw2-undergarden-crit')
const { integer } = require('../codecs')

const name = 'undergarden:utherium_crit'
function authority (pairs = [[349, name], [12, 'minecraft:dust']]) {
  const rows = pairs.map(([id, name]) => ({ id, name }))
  return { registry: 'minecraft:particle_type', getByName: n => rows.find(r => r.name === n), getById: i => rows.find(r => r.id === i) }
}
function frame (entity = 173, duration = 2, particle = 349) {
  const head = Buffer.alloc(9)
  head.writeInt32BE(entity, 1); head.writeInt32BE(duration, 5)
  return Buffer.concat([head, integer(particle)])
}
function world (has) {
  const level = Object.freeze({})
  return { level, getById: id => has(id) ? { id, level } : null }
}
test('current tracked entity only; broadcast to another level is a no-op', () => {
  const present = new Set([173, -7]); const w = world(id => present.has(id))
  for (const id of present) assert.deepEqual(observe(frame(id), authority(), w), {
    kind: 'tracking-emitter-request', entityId: id, particle: name, duration: 2
  })
  present.delete(173)
  assert.equal(observe(frame(), authority(), w), null)
})
test('requires live, mutually consistent world identity even when ID matches', () => {
  const check = w => observe(frame(), authority(), w)
  assert.throws(() => check({ getById: () => null }), /current entity view/)
  assert.throws(() => check({ level: {}, getById: id => ({ level: {}, id }) }), /Mismatched/)
  const w = { level: {}, getById: () => ({ id: 174, level: w.level }) }
  assert.throws(() => check(w), /Mismatched/)
  w.getById = () => { w.level = {}; return null }
  assert.throws(() => check(w), /Changed/)
})
test('rejects unsupported duration, non-source particle and mismatched registry before entity lookup', () => {
  const w = { level: {}, getById: () => assert.fail('must not resolve target') }
  assert.throws(() => observe(frame(1, 3), authority(), w), /duration/)
  for (const id of [12, 10000]) assert.throws(() => observe(frame(1, 2, id), authority(), w), /particle/)
  assert.throws(() => observe(frame(), { ...authority(), getByName: () => ({ name, id: 13 }) }, w), /particle/)
  assert.throws(() => observe(frame(), { ...authority(), registry: 'minecraft:item' }, w), /registry/)
})
test('rejects malformed and unknown frames', () => {
  const f = frame(); const header = f.subarray(0, 9)
  for (const bad of [f.subarray(0, 9), Buffer.concat([f, Buffer.from([0])]),
    Buffer.concat([header, Buffer.from([0x80, 0])]), Buffer.concat([header, Buffer.from([0xff, 0xff, 0xff, 0xff, 0x08])]),
    Buffer.concat([Buffer.from([1]), f.subarray(1)]), Buffer.concat([header, Buffer.from([0x80])])]) {
    assert.throws(() => observe(bad, authority(), world(() => true)))
  }
})
const dir = process.env.OMNI_PW2_UNDERGARDEN_CRIT_DIR
test('cross-read real stock ID0 writer and particle census', { skip: !dir }, () => {
  const read = file => fs.readFileSync(path.join(dir, file), 'ascii').trimEnd().split('\n')
  const all = read('particle-type-authority.tsv').map(line => line.split('\t'))
  assert.equal(all.length, 731); assert.equal(new Set(all.map(r => r[0])).size, 731)
  assert.equal(new Set(all.map(r => r[1])).size, 731)
  const reg = authority(all.map(([id, n]) => [Number(id), n]))
  const lines = read('undergarden-crit-native.tsv')
  assert.equal(lines.shift(), 'case\tentity\tduration\tparticle\tregistryId\toptions\tframeHex')
  assert.equal(lines.length, 3)
  for (const [i, line] of lines.entries()) {
    const [label, e, d, n, id, options, hex] = line.split('\t')
    assert.equal(label, ['original-shape', 'signed-int-control', 'non-options-control'][i])
    assert.equal(e, i === 1 ? '-7' : '173'); assert.equal(d, '2')
    assert.equal(options, i < 2 ? 'true' : 'false'); assert.equal(n, i < 2 ? name : 'minecraft:dust')
    assert.equal(reg.getByName(n).id, Number(id)); assert.equal(reg.getById(Number(id)).name, n)
    assert.match(hex, /^(?:[0-9a-f]{2})+$/)
    const f = Buffer.from(hex, 'hex')
    assert.deepEqual(f, frame(Number(e), 2, Number(id)))
    if (i < 2) {
      assert.deepEqual(observe(f, reg, world(x => x === Number(e))), { kind: 'tracking-emitter-request', entityId: Number(e), particle: name, duration: 2 })
      assert.equal(observe(f, reg, world(() => false)), null)
    } else assert.throws(() => observe(f, reg, world(() => true)), /Unproven crit particle/)
  }
})
