'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { CHANNEL, VERSION, ACTIONS, readPw2InventorySorterServerbound: read } = require('./pw2-inventory-sorter')

test('pinned stock PW2 Forge packet registry confirms ID 1; registration does not require a direction', () => {
  const registry = readFileSync(join(__dirname, '../../evidence/fixtures/pw2-native-packets-1.tsv'), 'utf8')
  const rows = registry.split(/\r?\n/).filter(line => line.split('\t')[0] === CHANNEL)
  assert.deepEqual(rows, [[CHANNEL, VERSION, 1, 'cpw.mods.inventorysorter.Network$ActionMessage', 'unspecified', 'true', 'true'].join('\t')])
})

test('decodes every real Java writer vector; original reader recovered all three actions and signed slot ints', () => {
  const rows = readFileSync(join(__dirname, 'pw2-inventory-sorter.golden.txt'), 'utf8').trim().split(/\r?\n/)
  const ids = [0, 1, 45, 128, 0x01020304, -1, -2147483648, 2147483647]
  assert.equal(rows.length, ACTIONS.length * ids.length)
  const seen = new Set()
  for (const row of rows) {
    const [tag, action, decimal, hex] = row.split(' ')
    assert.equal(tag, 'BODY'); assert.match(hex, /^[0-9a-f]{10}$/)
    const slotIndex = Number(decimal)
    // Real SimpleChannel index is attested separately by the stock Forge registry.
    const frame = Buffer.from('01' + hex, 'hex')
    assert.deepEqual(read(frame), { action, slotIndex })
    seen.add(action + ':' + slotIndex)
  }
  for (const action of ACTIONS) for (const id of ids) assert.ok(seen.has(action + ':' + id))
})

test('rejects other directions as an API matter (no client receiver or sender) and rejects malformed frames', () => {
  const api = require('./pw2-inventory-sorter')
  assert.deepEqual(Object.keys(api).sort(), ['ACTIONS', 'CHANNEL', 'MOD_SHA256', 'VERSION', 'readPw2InventorySorterServerbound'])
  const frame = Buffer.from('01020000002d', 'hex')
  for (let n = 0; n < frame.length; n++) assert.throws(() => read(frame.subarray(0, n)))
  for (const bad of [Buffer.concat([frame, Buffer.alloc(1)]), Buffer.from('000200000000', 'hex'),
    Buffer.from('018000000000', 'hex'), Buffer.from('010300000000', 'hex'), Array.from(frame)]) assert.throws(() => read(bad))
})
