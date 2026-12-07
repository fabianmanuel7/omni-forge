'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { checkLootr } = require('./pw2-check-lootr-atlas')

test('Lootr consumes a generated spawn with an externally supplied cart registry ID', () => {
  const registry = 'minecraft:entity_type\t0\tminecraft:pig\nminecraft:entity_type\t620\tlootr:lootr_minecart\n'
  assert.deepEqual(checkLootr(registry), { entityTypes: 2, cartTypeId: 620, projectionVerified: true, joinVerified: false })
})

test('an entity atlas with a missing or ambiguous cart ID is not accepted', () => {
  assert.throws(() => checkLootr('minecraft:entity_type\t1\tminecraft:pig\n'), /No Lootr cart/)
  assert.throws(() => checkLootr('minecraft:entity_type\t1\tminecraft:pig\nminecraft:entity_type\t1\tlootr:lootr_minecart\n'), /Invalid/)
})
