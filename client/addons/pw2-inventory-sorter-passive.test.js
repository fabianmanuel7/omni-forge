'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { CHANNEL, VERSION, createPw2InventorySorterPassiveHandler: create } = require('./pw2-inventory-sorter-passive')

test('stock no-input scope rejects even canonical native actions received in the opposite direction', () => {
  assert.equal(CHANNEL, 'inventorysorter:net')
  assert.equal(VERSION, '1')
  const state = create()
  assert.equal(state.version, VERSION)
  const poison = new Proxy({}, { get () { throw new Error('transport accessed') } })
  const report = () => { throw new Error('unexpected report') }
  const lines = readFileSync(join(__dirname, 'pw2-inventory-sorter.golden.txt'), 'utf8').trimEnd().split('\n')
  assert.equal(lines.length, 24)
  for (const line of lines) {
    const body = line.split(' ')[3]
    const frame = Buffer.from('01' + body, 'hex')
    assert.throws(() => state.play(frame, poison, report), /Unexpected clientbound/)
  }
  // Incoming content is never read or copied, including malformed data.
  assert.throws(() => state.play(poison, poison, report), /Unexpected clientbound/)
})

test('exposes no menu, sender or timer hooks and retires each connection independently', () => {
  const a = create(); const b = create()
  assert.deepEqual(Object.keys(a).sort(), ['disconnect', 'play', 'version'])
  assert.ok(Object.isFrozen(a))
  a.disconnect(); a.disconnect()
  assert.throws(() => a.play(null), /session closed/)
  assert.throws(() => b.play(null), /Unexpected clientbound/)
})
