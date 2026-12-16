'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { comp, int, list, string, writeUncompressed } = require('prismarine-nbt')
const { str, integer } = require('../codecs')
const { readLoginWorlds: read } = require('./pw2-passive-login-worlds')

const hats = 'ribbits:messages'
const tf = 'twilightforest:channel'
const bz = 'the_bumblezone:networking'
const local = '01234567-89ab-cdef-0123-456789abcdef'
const bytes = (...args) => Buffer.of(...args)
const f64 = value => { const buf = Buffer.alloc(8); buf.writeDoubleBE(value); return buf }
const request = Buffer.concat([bytes(7, 0, 0, 0, 1), Buffer.alloc(16, 255)])
const twilight = Buffer.concat([bytes(10), f64(1), f64(1), bytes(0, 0, 0, 1),
  str('twilightforest:giant_log_to_oak_planks'), bytes(0, 0, 0)])
const trades = (id, root) => Buffer.concat([bytes(id), writeUncompressed(comp(root), 'big')])
const common = { c: int(1), xp: int(0), w8: int(1), tgw: int(2) }
const row = { input: comp({ w: string('minecraft:amethyst_block') }),
  output: list(comp([{ ...common, w: list(string(['minecraft:stone'])) }, { t: string('forge:honey'), ...common }])) }
const main = trades(9, { main_trades: list(comp([row])) })
const random = trades(10, { randomize_trades: list(string(['forge:honey'])) })

test('Ribbits #7 reads the fixed-size count and returns only the local disabled-hat preference', () => {
  const response = read(hats, request, local)
  assert.deepEqual(response.event, { kind: 'ribbitsHatState', count: 1 })
  assert.equal(response.reply.toString('hex'), '050123456789abcdef0123456789abcdef00')
  assert.equal(read(hats, request).reply, undefined)
  assert.equal(read(hats, bytes(7, 0, 0, 0, 0), local).event.count, 0)
  for (const bad of [true, '', local + '-', '0'.repeat(32), 'a'.repeat(36)]) {
    assert.throws(() => read(hats, request, bad))
  }
  for (const bad of [bytes(7, 0), bytes(7, 255, 255, 255, 255), bytes(7, 0, 0, 16, 1),
    Buffer.concat([bytes(7, 0, 0, 0, 2), Buffer.alloc(32)])]) assert.throws(() => read(hats, bad, local))
})

test('Twilight #10 reads multipliers, both ordered string lists and all five flags', () => {
  const result = read(tf, twilight, local)
  assert.deepEqual(result, { event: { kind: 'twilightUncrafting', uncraftingMultiplier: 1, repairingMultiplier: 1,
    allowShapeless: false, disabledUncrafting: false, disabledTable: false,
    disabledRecipes: ['twilightforest:giant_log_to_oak_planks'], flipRecipeList: false, disabledModids: [], flipModidList: false } })
  const custom = Buffer.concat([bytes(10), f64(0.5), f64(0), bytes(1, 0, 1, 0, 1, 1), str('create'), bytes(1)])
  assert.deepEqual(read(tf, custom).event.disabledModids, ['create'])
  for (const value of [Infinity, NaN, -1]) {
    const bad = Buffer.from(twilight); bad.writeDoubleBE(value, 9)
    assert.throws(() => read(tf, bad))
  }
  const bad = Buffer.from(twilight); bad[18] = 3
  assert.throws(() => read(tf, bad))
  assert.throws(() => read(tf, Buffer.concat([twilight.subarray(0, 20), integer(4097)])))
})

test('Bumblezone #9/#10 validates each nested tag and trade without retaining player or item data', () => {
  assert.deepEqual(read(bz, main).event, { kind: 'queenMainTrades', rows: 1, outputs: 2, items: 1 })
  assert.deepEqual(read(bz, random).event, { kind: 'queenRandomizeTrades', rows: 1, outputs: 0, items: 0 })
  // The empty ListTag emitted by Minecraft uses type END.
  const empty = Buffer.from('0a0a000009001072616e646f6d697a655f747261646573000000000000', 'hex')
  assert.equal(read(bz, empty).event.rows, 0)
  for (const invalid of [{ c: int(0) }, { c: int(65) }, { xp: int(-1) }, { tgw: int(0) }, { w8: int(-1) },
    { unknown: string('minecraft:air') }, { w: string('minecraft:air') }, { t: string('not a resource') }]) {
    const wrong = { ...row, output: list(comp([{ ...common, ...invalid }])) }
    assert.throws(() => read(bz, trades(9, { main_trades: list(comp([wrong])) })))
  }
  const bad = Buffer.from(main); bad.writeInt32BE(0x7fffffff, 19)
  assert.throws(() => read(bz, bad))
  assert.throws(() => read(bz, trades(10, { randomize_trades: list(int([1])) })))
  assert.throws(() => read(bz, trades(9, { main_trades: list(comp([{ output: row.output }])) })))
})

test('World login frames reject cross-channel, trailing, truncated and oversized data', () => {
  for (const [channel, packet] of [[hats, request], [tf, twilight], [bz, main], [bz, random]]) {
    for (let n = 0; n < packet.length; n++) assert.throws(() => read(channel, packet.subarray(0, n), local))
    assert.throws(() => read(channel, Buffer.concat([packet, bytes(0)]), local))
    assert.throws(() => read('example:unrelated', packet, local))
    assert.throws(() => read(channel, Buffer.alloc(1048577), local))
  }
  assert.throws(() => read(bz, twilight))
  assert.throws(() => read(tf, random))
})
