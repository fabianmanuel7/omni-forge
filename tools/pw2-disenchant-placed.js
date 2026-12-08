'use strict'
const { Reader } = require('../client/codecs')
const { decodePw2DisenchantingItems } = require('../client/addons/pw2-disenchanting-items')

const table = 'disenchanting_table:disenchanting_table'
const names = ['air', 'placed', 'stone', 'recreated', 'restored']
const blockNames = ['minecraft:air', table, 'minecraft:stone', table, 'minecraft:air']
const items = ['minecraft:iron_pickaxe', 'create:andesite_alloy']
const header = 'stage\tx\ty\tz\tblock\tstate\tblockUpdateBody\ttable\titemFrame\tpickId\talloyId'
function integer (s, min, max) {
  if (!/^(?:0|-?[1-9]\d{0,9})$/.test(s) || +s < min || +s > max) throw Error('Invalid placed-table integer')
  return +s
}
function bytes (s, max) {
  if (s.length > max * 2 || !/^(?:[0-9a-f]{2})+$/.test(s)) throw Error('Invalid placed-table frame')
  return Buffer.from(s, 'hex')
}
function position (n) {
  return { x: Number(BigInt.asIntN(26, n >> 38n)), y: Number(BigInt.asIntN(12, n)), z: Number(BigInt.asIntN(26, n >> 12n)) }
}
function same (a, b) { return a.x === b.x && a.y === b.y && a.z === b.z }
function check (yes) { if (!yes) throw Error('Placed Disenchanting Table capture mismatch') }

// Independent read of both captured wire bodies and exact document. This is NOT a chunk cache or a PLAY handler.
function verifyPw2DisenchantPlaced (tsv, registry) {
  check(typeof tsv === 'string' && tsv.length <= 64 * 1024 && tsv.endsWith('\n') && !tsv.includes('\r'))
  const lines = tsv.slice(0, -1).split('\n')
  check(lines.shift() === header && lines.length === 5)
  let originalPos; let itemsHex; let pickId; let alloyId
  const stateByBlock = new Map(); const keyByState = new Map()
  const stages = lines.map((line, i) => {
    const cols = line.split('\t')
    check(cols.length === 11)
    const [stage, x, y, z, block, state, updateHex, present, itemHex, pickRaw, alloyRaw] = cols
    check(stage === names[i] && block === blockNames[i] && present === String(block === table))
    const row = { x: integer(x, -(2 ** 25), 2 ** 25 - 1), y: integer(y, -2048, 2047), z: integer(z, -(2 ** 25), 2 ** 25 - 1) }
    if (!originalPos) originalPos = row
    check(same(originalPos, row))
    const id = integer(state, 0, 0x7fffffff)
    check(!stateByBlock.has(block) || stateByBlock.get(block) === id)
    check(!keyByState.has(id) || keyByState.get(id) === block)
    stateByBlock.set(block, id); keyByState.set(id, block)
    const r = new Reader(bytes(updateHex, 16))
    check(same(position(r.take(8).readBigUInt64BE()), row) && r.count(0x7fffffff) === id); r.finish()
    const a = integer(pickRaw, 0, 0x7fffffff); const b = integer(alloyRaw, 0, 0x7fffffff)
    check(a !== b)
    if (i === 0) { pickId = a; alloyId = b; itemsHex = itemHex }
    check(a === pickId && b === alloyId && itemsHex === itemHex)
    const ids = [{ id: a, name: items[0] }, { id: b, name: items[1] }]
    const witness = registry || { registry: 'minecraft:item', getById: id => ids.find(v => v.id === id), getByName: name => ids.find(v => v.name === name) }
    const decoded = decodePw2DisenchantingItems(bytes(itemHex, 4096), witness)
    check(same(decoded.pos, row) && decoded.slots[2] === null)
    for (let j = 0; j < 2; j++) check(decoded.slots[j]?.name === ids[j].name && decoded.slots[j].itemId === ids[j].id && decoded.slots[j].count === (j === 0 ? 1 : 3))
    check(decoded.slots[0].shareTagHex !== null)
    const { parseUncompressed } = require(require.resolve('prismarine-nbt', { paths: [require.resolve('../client/package.json')] }))
    for (let j = 0; j < 2; j++) {
      const tag = decoded.slots[j].shareTagHex
      if (tag !== null) {
        const marker = parseUncompressed(Buffer.from(tag, 'hex'), 'big').value.OmniPlaced
        check(marker?.type === 'int' && marker.value === (j === 0 ? 314159 : 271828))
      }
    }
    return Object.freeze({ stage, block, wireStateId: id, applied: present === 'true' })
  })
  return Object.freeze({ stages: Object.freeze(stages), pos: Object.freeze(originalPos), distinctStates: stateByBlock.size,
    applied: stages.filter(s => s.applied).length, independentItemRegistry: registry !== undefined })
}
module.exports = { verifyPw2DisenchantPlaced }
