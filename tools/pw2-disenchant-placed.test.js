'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const { integer } = require('../client/codecs')
const { verifyPw2DisenchantPlaced: verify } = require('./pw2-disenchant-placed')
const opt = process.env.OMNI_PW2_DISENCHANT_PLACED_DIR
function synthetic () {
  const pos = Buffer.alloc(8)
  pos.writeBigUInt64BE((BigInt.asUintN(26, -17n) << 38n) | (BigInt.asUintN(26, -1n) << 12n) | 255n)
  const item = Buffer.concat([Buffer.from('0200000003010a010a000003000a4f6d6e69506c616365640004cb2f00010b030000','hex'), pos])
  const rows = ['air', 'placed', 'stone', 'recreated', 'restored'].map((s, i) => {
    const b = [0, 2, 1, 2, 0][i]
    return [s, -17, 255, -1, ['minecraft:air','minecraft:stone','disenchanting_table:disenchanting_table'][b], b,
      Buffer.concat([pos, integer(b)]).toString('hex'), b === 2, item.toString('hex'), 10, 11].join('\t')
  })
  return 'stage\tx\ty\tz\tblock\tstate\tblockUpdateBody\ttable\titemFrame\tpickId\talloyId\n' + rows.join('\n') + '\n'
}
test('full ordered placed-table replay, signed coordinates, repeated original body, distinct block states and typed item tag', () => {
  const s = synthetic()
  const r = verify(s)
  assert.deepEqual(r.pos, { x: -17, y: 255, z: -1 }); assert.equal(r.applied, 2); assert.equal(r.distinctStates, 3)
  assert.deepEqual(r.stages.map(p => p.applied), [false, true, false, true, false])
  for (const altered of [s.replace('stone\t-17','stone\t17'), s.replace('recreated\t','placed\t'), s.replace('\tfalse\t','\ttrue\t'),
    s.replace('0004cb2f', '0004cb2e'), s.replaceAll('0004cb2f','0004cb2e'), s.replace('minecraft:stone','minecraft:air'),
    s.replace('minecraft:stone\t1', 'minecraft:stone\t2'), s + '\n']) assert.throws(() => verify(altered))
})
test('same-boot native real table lifecycle and original MOD+vanilla packet bodies', { skip: !opt }, () => {
  const registryPath = join(opt,'item-authority.tsv'); let registry
  if (existsSync(registryPath)) {
    const lines = readFileSync(registryPath,'ascii').trimEnd().split('\n')
    assert.equal(lines.shift(), 'name\tid')
    const n = new Map(); const d = new Map()
    for (const line of lines) { const [name, id] = line.split('\t'); const row = { name, id: +id }; n.set(name,row); d.set(+id,row) }
    assert.equal(n.size,17064); assert.equal(d.size,17064)
    registry = { registry: 'minecraft:item', getById: id => d.get(id), getByName: name => n.get(name) }
  }
  const r = verify(readFileSync(join(opt,'disenchant-placed.tsv'),'ascii'),registry)
  assert.equal(r.applied,2); assert.equal(r.independentItemRegistry,!!registry)
})
