'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { summarizeNativeItemNames } = require('./pw2-item-name-set')

const names = ['minecraft:air', 'farmersdelight:bamboo_basket', 'minecraft:shulker_shell',
  ...Array.from({ length: 17061 }, (_, i) => 'fixture:item_' + i)]
const table = names => Buffer.from('name\tid\n' + names.map(([name, id]) => name + '\t' + id + '\n').join(''), 'ascii')

test('native item fingerprint pins canonical names but does not pin order or numeric IDs', () => {
  const original = names.map((name, id) => [name, id])
  const permuted = names.map((name, id) => [name, id ? id + 5000 : 0]).reverse()
  const expected = summarizeNativeItemNames(table(original))
  assert.equal(expected.count, 17064)
  assert.match(expected.namesSha256, /^[a-f0-9]{64}$/)
  assert.deepEqual(summarizeNativeItemNames(table(permuted)), expected)
  original[20][0] = 'fixture:changed'
  assert.notEqual(summarizeNativeItemNames(table(original)).namesSha256, expected.namesSha256)
})

test('native item table rejects invalid rows, duplicate IDs/names, alias rows, and incomplete tables', () => {
  const edits = [
    rows => { rows[3][1] = rows[4][1] },
    rows => { rows[8][0] = rows[7][0] },
    rows => { rows[9][0] = 'farmersdelight:basket' },
    rows => { rows[0][1] = '01' },
    rows => { rows[2][0] = 'invalid' },
    rows => { rows.pop() }
  ]
  for (const change of edits) {
    const rows = names.map((name, id) => [name, id])
    change(rows)
    assert.throws(() => summarizeNativeItemNames(table(rows)), /PW2/)
  }
})
