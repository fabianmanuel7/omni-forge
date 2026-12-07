'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { integer, str, list } = require('../client/codecs')
const { inspect, audit } = require('./pw2-snapshot-audit')

function frame (name, entries, aliases = []) {
  return Buffer.concat([integer(3), str(name), Buffer.from([1]),
    list(entries, ([key, id]) => Buffer.concat([str(key), integer(id)])),
    list(aliases, ([from, to]) => Buffer.concat([str(from), str(to)])),
    integer(0), integer(0)])
}

test('snapshot inventory keeps wire structure, stock validation and custom names separate', () => {
  const base = frame('minecraft:item', [['minecraft:apple', 2]])
  assert.equal(inspect(base).baseValidator, 'accepted')
  const modded = frame('minecraft:item', [['minecraft:apple', 2], ['example:pear', 3]])
  assert.equal(inspect(modded).baseValidator, 'rejects-mod-entries')
  assert.equal(inspect(modded).nonVanillaEntries, 1)
  const aliases = frame('minecraft:item', [['minecraft:apple', 2]], [['old:apple', 'minecraft:apple']])
  assert.equal(inspect(aliases).baseValidator, 'rejects-remapping')
  assert.equal(inspect(frame('example:registry', [['example:pear', 3]])).baseValidator, 'not-a-base-registry')
  assert.throws(() => inspect(base.subarray(0, -1)))
  assert.throws(() => inspect(Buffer.concat([base, integer(0)])))
})

test('all native PW2 registry captures pass structural parsing against the same-run manifest', {
  skip: !process.env.OMNI_PW2_REGISTRY_FRAMES_DIR
}, () => {
  const result = audit(process.env.OMNI_PW2_REGISTRY_FRAMES_DIR)
  assert.equal(result.length, 28)
  assert.ok(result.some(row => row.name === 'minecraft:block' && row.entries > 10000 && row.baseValidator !== 'accepted'))
  assert.ok(result.some(row => row.name === 'minecraft:command_argument_type' && row.baseValidator === 'not-a-base-registry'))
})
