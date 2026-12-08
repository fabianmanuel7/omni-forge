'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { readFileSync } = require('node:fs')
const { Reader, integer, str } = require('../codecs')
const { installPw2MeleeType, installPw2LiveMeleeType, decodePw2MeleeSync } = require('./pw2-lrt-melee')
const { normalize } = require('../session')
const NAME = 'lrtactical:normal'
const tsv = id => Buffer.from('name\tid\n' + NAME + '\t' + id + '\n')
const snapshot = id => ({ entries: new Map([[NAME, id]]), aliases: new Map(), overrides: new Map(), blocked: [] })

test('local LR Tactical type retains same-boot native ID; altered authorities and remaps fail', () => {
  const v = installPw2MeleeType(snapshot(23), tsv(23))
  assert.equal(v.registry, 'lrtactical:melee_type')
  assert.equal(v.count, 1)
  assert.deepEqual(v.getByName(NAME), { name: NAME, id: 23 })
  assert.equal(v.getByName(NAME), v.getById(23))
  assert.equal(v.getById(0), undefined)
  assert.ok(Object.isFrozen(v.getById(23)))
  for (const authority of [undefined, tsv('02'), tsv(0), Buffer.concat([tsv(23), Buffer.from('\n')]), tsv(2 ** 31)]) {
    assert.throws(() => installPw2MeleeType(snapshot(23), authority))
  }
  for (const change of [{ entries: new Map() }, { blocked: [0] }, { overrides: new Map([[NAME, NAME]]) },
    { aliases: new Map([[NAME, NAME]]) }]) {
    assert.throws(() => installPw2MeleeType({ ...snapshot(23), ...change }, tsv(23)))
  }
})

function group (id, rows) {
  return Buffer.concat([integer(id), integer(rows.length), ...rows.flatMap(([name, json]) => [str(name), str(json)])])
}
test('live LR Tactical uses each connection ID without a detached PLAY witness', () => {
  const input = snapshot(407)
  const current = installPw2LiveMeleeType(input)
  const previous = installPw2LiveMeleeType(snapshot(0))
  input.entries.clear()
  assert.ok(Object.isFrozen(current) && Object.isFrozen(current.getById(407)))
  assert.equal(current.registry, 'lrtactical:melee_type')
  assert.deepEqual(current.getByName(NAME), { name: NAME, id: 407 })
  assert.equal(current.getById(407), current.getByName(NAME))
  assert.equal(current.getById(0), undefined)
  assert.equal(previous.getById(407), undefined)
  assert.equal(previous.getByName(NAME).id, 0)
  assert.throws(() => decodePw2MeleeSync(Buffer.alloc(0), current), /Missing local LR Tactical type registry/)
})

test('live LR Tactical registry refuses unknown, malformed and remapped types', () => {
  assert.throws(() => normalize({ pw2LiveLrtMelee: true }), { code: 'INVALID_PW2_LRT_MELEE_MODE' })
  for (const wrong of [
    null,
    { ...snapshot(0), entries: new Map() },
    { ...snapshot(0), entries: new Map([['lrtactical:other', 0]]) },
    { ...snapshot(0), entries: new Map([[NAME, 0], ['lrtactical:other', 1]]) },
    { ...snapshot(0), aliases: new Map([[NAME, NAME]]) },
    { ...snapshot(0), overrides: new Map([[NAME, NAME]]) },
    { ...snapshot(0), blocked: [7] },
    ...[-1, 2 ** 31, 0.5, '0', Number.NaN].map(snapshot)
  ]) assert.throws(() => installPw2LiveMeleeType(wrong), /stock LR Tactical type/)
})
const view = installPw2MeleeType(snapshot(0), tsv(0))
test('detached pack-sync refuses partial catalogs, malformed groups and unobserved assets', () => {
  const framed = (...groups) => Buffer.concat([integer(1), integer(3), ...groups])
  const empty = id => group(id, [])
  assert.throws(() => decodePw2MeleeSync(framed(empty(0), empty(1), empty(2)), view), /Unverified/)
  assert.throws(() => decodePw2MeleeSync(framed(empty(0), empty(0), empty(2)), view), /Repeated/)
  assert.throws(() => decodePw2MeleeSync(framed(empty(0), empty(1), empty(2)), {}), /Missing/)
  for (const [rows, error] of [
    [[['test:one', '{}'], ['test:one', '{}']], /repeated/],
    [[['test:one', '{"type":0}']], /Unknown/],
    [[['test:one', '{"type":"other:normal"}']], /Unknown/],
    [[['test:one', '{}']], /Unverified/],
    [[['test:one', 'null']], /Invalid/]
  ]) assert.throws(() => decodePw2MeleeSync(framed(empty(0), empty(1), group(2, rows)), view), error)
})

const dir = process.env.OMNI_PW2_LRT_MELEE_DIR
test('original SPackSyncMessage, all stock getType identities and map-order independence', { skip: !dir }, () => {
  const read = f => readFileSync(join(dir, f))
  const authority = read('lrt-melee-authority.tsv')
  const id = Number(authority.toString().trim().split('\n')[1].split('\t')[1])
  const v = installPw2MeleeType(snapshot(id), authority)
  const frame = read('lrt-pack-sync.bin')
  const live = installPw2LiveMeleeType(snapshot(id))
  assert.deepEqual(live.getById(id), v.getById(id))
  assert.throws(() => decodePw2MeleeSync(frame, live), /Missing local LR Tactical type registry/)
  const result = decodePw2MeleeSync(frame, v)
  const rows = read('lrt-melee-summary.tsv').toString().trimEnd().split('\n').slice(1).map(line => {
    const [asset, type, lookup] = line.split('\t')
    assert.ok(['default', 'explicit'].includes(lookup))
    return { asset, type, defaulted: lookup === 'default' }
  })
  assert.ok(rows.length > 0)
  assert.deepEqual(result.melee, rows)
  assert.equal(result.groups, 3)
  assert.ok(Object.isFrozen(result.melee))
  const r = new Reader(frame)
  assert.equal(r.byte(), 1); assert.equal(r.count(), 3)
  const groups = []
  for (let n = 0; n < 3; n++) {
    const ordinal = r.count()
    groups.push({ ordinal, rows: r.list(r => [r.resource(), r.string(65535)], 64) })
  }
  r.finish()
  const reframe = () => Buffer.concat([integer(1), integer(3), ...groups.map(g => group(g.ordinal, g.rows))])
  groups.reverse().forEach(g => g.rows.reverse())
  assert.deepEqual(decodePw2MeleeSync(reframe(), v), result)
  const first = groups.find(g => g.rows.length)
  first.rows[0][0] = '\ufeff' + first.rows[0][0]
  assert.throws(() => decodePw2MeleeSync(reframe(), v), /Invalid/)
  first.rows[0][0] = first.rows[0][0].slice(1)
  first.rows[0][1] = '\ufeff' + first.rows[0][1]
  assert.throws(() => decodePw2MeleeSync(reframe(), v))
  first.rows[0][1] = first.rows[0][1].slice(1) + ' '
  assert.throws(() => decodePw2MeleeSync(reframe(), v), /Unverified/)
  assert.throws(() => decodePw2MeleeSync(frame.subarray(0, -1), v))
})
