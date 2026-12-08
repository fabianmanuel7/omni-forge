'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { CHANNEL, VERSION, createPw2BountifulBoardSelectHandler: create, readPw2BountifulCriteria: read } = require('./pw2-bountiful-board')
const hash = x => createHash('sha256').update(x).digest('hex')
function frame (s) { const b = Buffer.from(s); return Buffer.concat([Buffer.of(1, b.length), b]) }

test('select_bounty is a manual server action only: no UI, sender, silent receive, or callback', () => {
  assert.equal(CHANNEL, 'bountiful:select_bounty')
  assert.equal(VERSION, '1')
  const a = create(); const b = create()
  const no = new Proxy({}, { get () { assert.fail('no transport access') } })
  const report = () => assert.fail('no client event')
  assert.deepEqual(Object.keys(a).sort(), ['disconnect', 'play', 'version'])
  assert.equal(a.version, VERSION)
  for (const v of [null, Buffer.of(1), frame('{"slot":0,"objIndex":0}'), Buffer.alloc(1024)]) {
    assert.throws(() => a.play(v, no, report), /Unexpected clientbound/)
  }
  a.disconnect(); a.disconnect()
  assert.throws(() => a.play(null, no, report), /session closed/)
  assert.throws(() => b.play(null, no, report), /Unexpected clientbound/)
})

test('canonical detached criteria fields match four original reader/writer digests, without inventory action', () => {
  const rows = readFileSync(join(__dirname, 'pw2-bountiful-board-vectors.tsv'), 'utf8')
  assert.equal(hash(rows),'349ef21e57e0d00e988c05e93ce2182abfc7cdbe8dbbe0b963e1cf6a7dadf47e')
  const lines = rows.trimEnd().split('\n')
  assert.equal(lines.length, 7)
  for (const line of lines.slice(3)) {
    const [kind, s, o, size, digest] = line.split('\t')
    assert.equal(kind, 'criteria')
    const slot = +s; const objIndex = +o
    const wire = frame(JSON.stringify({ slot, objIndex }))
    assert.equal(wire.length, +size)
    assert.equal(hash(wire), digest)
    const res = read(wire)
    assert.deepEqual(res, {slot, objIndex})
    assert.ok(Object.isFrozen(res))
  }
})

test('detached criteria reader rejects wrong shape, range, length, or trailing bytes', () => {
  for (const v of [null, Buffer.of(1), frame('{"slot":0,"objIndex":0}\n'), frame('{"slot":0,"slot":1,"objIndex":2}'),
    frame('{"slot":0,"objIndex":2147483648}'), frame('{"slot":0,"objIndex":-2147483649}'), frame('{"slot":-0,"objIndex":0}'),
    frame('{"slot":0,"objIndex":1.5}'), frame('{"slot":1,"objIndex":"0"}'), frame('{"objIndex":0,"slot":0}')]) {
    assert.throws(() => read(v),/Invalid Bountiful/)
  }
  const x = frame('{"slot":-2147483648,"objIndex":2147483647}')
  assert.deepEqual(read(x), { slot: -2147483648, objIndex: 2147483647 })
  for (let i=0;i<x.length;i++) assert.throws(()=>read(x.subarray(0,i)), /Invalid Bountiful/)
  const wrongId = Buffer.from(x); wrongId[0] = 2
  assert.throws(()=>read(wrongId),/Invalid Bountiful/)
})

test('registered original writers in same-boot Forge equal standalone checked-in digests', {skip: !process.env.OMNI_PW2_BOUNTIFUL_BOARD_DIR}, () => {
  const actual = readFileSync(join(process.env.OMNI_PW2_BOUNTIFUL_BOARD_DIR, 'bountiful-board.tsv'))
  assert.deepEqual(actual, readFileSync(join(__dirname, 'pw2-bountiful-board-vectors.tsv')))
})
