'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readDeepAetherSync } = require('./pw2-deep-aether-sync')

function i32 (n) { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
function vector (index, entity, key, type, value) {
  const name = Buffer.from(key, 'utf8')
  return Buffer.concat([Buffer.from([index]), i32(entity), Buffer.from([name.length]), name, i32(type),
    Buffer.from([value == null ? 0 : 1]), value == null ? Buffer.alloc(0) : type === 3 ? Buffer.from([value ? 1 : 0]) : i32(value)])
}
const fields = [
  ['setSliderSlamActivated', 0, 3], ['setBladeOfLuckDamage', 0, 0], ['setWindShieldCooldown', 0, 0],
  ['setFloatyScarfWrappedAroundNeck', 0, 3], ['setMoaEffectAmplifier', 1, 0]
]
test('PW2 Deep Aether detached parser restricts IDs, owners, keys, types and representations', () => {
  for (const [field, index, t] of fields) {
    for (const value of t === 3 ? [false, true, null] : [-2147483648, -1, 0, 2147483647, null]) {
      const frame = vector(index, 421, field, t, value)
      assert.deepEqual(readDeepAetherSync(frame), { index, entityId: 421, field, value })
      assert.throws(() => readDeepAetherSync(frame.subarray(0, -1)))
      assert.throws(() => readDeepAetherSync(Buffer.concat([frame, Buffer.of(0)])))
      assert.throws(() => readDeepAetherSync(vector(1 - index, 421, field, t, value)))
    }
    assert.throws(() => readDeepAetherSync(vector(index, 42, field, t === 0 ? 3 : 0, null)))
  }
  for (const name of ['__proto__', 'toString', 'setWindShieldCooldown\0', '\uFEFFsetWindShieldCooldown']) {
    assert.throws(() => readDeepAetherSync(vector(0, 42, name, 0, null)))
  }
  const b = vector(0, 2, 'setSliderSlamActivated', 3, false); b[b.length - 1] = 2
  assert.throws(() => readDeepAetherSync(b)); b[b.length - 2] = 2
  assert.throws(() => readDeepAetherSync(b))
  assert.throws(() => readDeepAetherSync(vector(2, 2, 'setMoaEffectAmplifier', 0, null)))
})

const dir = process.env.OMNI_PW2_DEEP_AETHER_SYNC_DIR
test('Deep Aether decoder matches original registered frames, concrete holder fields and blade transitions', { skip: !dir }, () => {
  const lines = fs.readFileSync(path.join(dir, 'deep-aether-sync.tsv'), 'utf8').trimEnd().split('\n')
  assert.equal(lines.shift(), 'id\towner\tentityId\tkey\ttype\tvalue\tbefore\tafter\toldBlade\tchanged\thex')
  assert.equal(lines.length, 18)
  const ids = new Map()
  const js = { setSliderSlamActivated: false, setBladeOfLuckDamage: 0, setWindShieldCooldown: 0, setFloatyScarfWrappedAroundNeck: false, setMoaEffectAmplifier: 0 }
  const seen = new Set()
  let oldBlade = 6; let changed = false
  for (const line of lines) {
    const [id, owner, entityId, key, type, value, before, after, old, flag, hex] = line.split('\t')
    assert.match(hex, /^(?:[\da-f]{2})+$/)
    const field = fields.find(row => row[0] === key)
    assert.ok(field); assert.equal(+id, field[1]); assert.equal(type, field[2] === 3 ? 'BOOLEAN' : 'INT')
    assert.equal(owner, +id === 0 ? 'player' : 'moa')
    assert.ok(!seen.has(key + '/' + value)); seen.add(key + '/' + value)
    assert.ok(Number.isInteger(+entityId) && +entityId > 0)
    if (ids.has(owner)) assert.equal(ids.get(owner), +entityId)
    ids.set(owner, +entityId)
    const p = readDeepAetherSync(Buffer.from(hex, 'hex'))
    assert.equal(p.index, +id); assert.equal(p.entityId, +entityId); assert.equal(p.field, key)
    assert.equal(String(p.value), value); assert.equal(before, String(js[key]))
    if (p.value !== null) {
      if (key === 'setBladeOfLuckDamage') { oldBlade = js[key]; changed = true }
      js[key] = p.value
    }
    assert.equal(after, String(js[key])); assert.equal(old, +id === 0 ? String(oldBlade) : '-')
    assert.equal(flag, +id === 0 ? String(changed) : '-')
  }
  assert.notEqual(ids.get('moa'), ids.get('player'))
  for (const [key, , t] of fields) for (const val of t === 3 ? ['true', 'false', 'null'] : ['-2147483648', '0', '2147483647', 'null']) {
    assert.ok(seen.has(key + '/' + val))
  }
})
