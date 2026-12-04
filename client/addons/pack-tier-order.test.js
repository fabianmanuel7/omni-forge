'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { list, str } = require('../codecs')
const { decodeTierOrder } = require('../forge-stock')
const { PACK_TIER_ORDER, decodePackTierOrder } = require('./pack-tier-order')

const golden = Buffer.from(readFileSync(join(__dirname, 'pack-tier-order-golden.hex'), 'utf8').trim(), 'hex')
const packet = (order, id = 0) => Buffer.concat([Buffer.from([id]), list(order, str)])

test('exact pack accepts all seven tiers from the original Forge writer, stock policy unchanged', () => {
  const order = decodePackTierOrder(golden)
  assert.deepEqual(order, [
    'minecraft:wood', 'minecraft:gold', 'minecraft:stone', 'minecraft:iron',
    'minecraft:diamond', 'minecraft:netherite', 'tetra:maxed_forge_hammer'
  ])
  assert.ok(Object.isFrozen(order))
  assert.deepEqual(packet(order), golden)
  assert.throws(() => decodeTierOrder(golden), /unimplemented mod tier/)
  assert.deepEqual(decodeTierOrder(packet(order.slice(0, -1))), order.slice(0, -1))
})

test('reject missing, unknown, duplicate, out-of-order and malformed exact pack tier entries', () => {
  assert.throws(() => decodePackTierOrder(packet(PACK_TIER_ORDER, 1)), /discriminator/)
  assert.throws(() => decodePackTierOrder(packet(PACK_TIER_ORDER.slice(0, -1))), /differs/)
  assert.throws(() => decodePackTierOrder(packet([...PACK_TIER_ORDER.slice(0, -1), 'example:more'])), /differs/)
  assert.throws(() => decodePackTierOrder(packet([...PACK_TIER_ORDER.slice(0, -1), PACK_TIER_ORDER[0]])), /differs/)
  assert.throws(() => decodePackTierOrder(packet(PACK_TIER_ORDER.slice().reverse())), /differs/)
  assert.throws(() => decodePackTierOrder(Buffer.concat([golden, Buffer.from([0])])), /trailing/)
  assert.throws(() => decodePackTierOrder(golden.subarray(0, -1)), /end of packet/)
})
