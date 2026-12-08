'use strict'
const { RESOURCE } = require('../client/codecs')
const { decodePw2DisenchantingItems } = require('../client/addons/pw2-disenchanting-items')
const FORGE = 'net.minecraftforge.common.extensions.IForgeItem'
const CLASS = /^(?:[A-Za-z_$][A-Za-z_$0-9]*\.)+[A-Za-z_$][A-Za-z_$0-9]*$/
function requireThat (ok) { if (!ok) throw Error('Inconsistent Disenchanting Table item owner evidence') }
function className (s) { return typeof s === 'string' && s.length <= 512 && CLASS.test(s) }
function resource (s) { return s.length <= 256 && RESOURCE.test(s) && !/\s/.test(s) }
function cols (data, header, maxBytes, maxRows) {
  requireThat(typeof data === 'string' && data.length < maxBytes && !data.includes('\r') && data.endsWith('\n'))
  const rows = data.slice(0,-1).split('\n')
  requireThat(rows.shift() === header && rows.length > 0 && rows.length <= maxRows)
  return rows.map(x => x.split('\t'))
}
function numeric (s) {
  requireThat(/^(?:0|[1-9][0-9]{0,9})$/.test(s) && Number(s) <= 0x7fffffff)
  return +s
}
function bool (s) { requireThat(s === 'true' || s === 'false'); return s === 'true' }
function verifyDisenchantItemOwners (owners, samples, authority, expectedItems = 17064) {
  requireThat(Number.isSafeInteger(expectedItems) && expectedItems > 0 && expectedItems <= 20000)
  const nr = new Map(); const ir = new Map()
  for (const parts of cols(authority, 'name\tid', 8<<20, expectedItems)) {
    requireThat(parts.length === 2)
    const [name, raw] = parts; const id = numeric(raw)
    requireThat(resource(name) && !nr.has(name) && !ir.has(id))
    const row = { id, name }; nr.set(name, row); ir.set(id, row)
  }
  requireThat(nr.size === expectedItems && nr.has('minecraft:air'))
  const registry = { registry:'minecraft:item', getById:id => ir.get(id), getByName:name => nr.get(name) }
  const seenClasses = new Map(); const unknownClasses = new Set(); const unresolvedNames = []; const groups = new Map(); let prev = ''; let count = 0; let unknownItems = 0
  let defaultShareItems = 0; let customInitCapsItems = 0
  for (const parts of cols(owners,'name\tid\tclass\tget\tread\tinitCaps\tdamageable\toverrideNbt',32<<20,expectedItems)) {
    requireThat(parts.length === 8)
    const [name, raw, type, ...hooks] = parts; const id = numeric(raw)
    requireThat(className(type) && name > prev && nr.get(name)?.id === id)
    prev = name; count++
    const tuple = hooks.join('\t')
    requireThat(!seenClasses.has(type) || seenClasses.get(type) === tuple)
    seenClasses.set(type,tuple)
    if (hooks.includes('?')) {
      requireThat(hooks.every(k => k === '?')); unknownItems++; unknownClasses.add(type); unresolvedNames.push(name); continue
    }
    requireThat(hooks.every(className))
    if (hooks[0] === FORGE && hooks[1] === FORGE) defaultShareItems++
    if (hooks[2] !== FORGE) customInitCapsItems++
    let group = groups.get(tuple)
    if (!group) { group = { get:hooks[0], read:hooks[1], initCaps:hooks[2], damageable:hooks[3], overrideNbt:hooks[4], items:0, representative:null }; groups.set(tuple, group) }
    group.items++
    if (!group.representative && name !== 'minecraft:air') group.representative = name
  }
  requireThat(count === expectedItems)
  const order = [...groups.values()].filter(g=>g.representative).sort((a,b)=>a.representative < b.representative ? -1 : 1)
  requireThat(order.length > 0 && order.length < 1024)
  const expected = order.flatMap(g=>['untouched','marked'].map(label=>({g,label})))
  const vectors = cols(samples,'name\tcase\tstatus\tgate\twireMarker\treadMarker\tmanualEqual\tframeHex',16<<20,2048)
  requireThat(vectors.length === expected.length)
  let compared = 0; let exactManual = 0; let retained = 0; let blocked = 0
  for (let i=0;i<vectors.length;i++) {
    const parts = vectors[i]; const { g, label } = expected[i]
    requireThat(parts.length === 8 && parts[0] === g.representative && parts[1] === label)
    const [, , status, gateRaw, wireRaw, readRaw, manualRaw, hex] = parts
    if (status.startsWith('blocked:')) {
      requireThat(className(status.slice(8)) && parts.slice(3).every(k=>k === '-')); blocked++; continue
    }
    const gate = bool(gateRaw); const wireMarker = bool(wireRaw); const readMarker = bool(readRaw); const manual = bool(manualRaw)
    requireThat(status === 'ok' && hex.length > 0 && hex.length <= 2 * 65536 && /^(?:[a-f0-9]{2})+$/.test(hex))
    const body = decodePw2DisenchantingItems(Buffer.from(hex,'hex'),registry)
    const slot = body.slots[0]
    requireThat(body.pos.x === 1 && body.pos.y === 192 && body.pos.z === -1 && slot?.name === g.representative && slot.count === 1 &&
      body.slots[1] === null && body.slots[2] === null && (gate || slot.shareTagHex === null))
    let wire = false
    if (slot.shareTagHex !== null) {
      const { parseUncompressed } = require(require.resolve('prismarine-nbt', { paths:[require.resolve('../client/package.json')] }))
      const value = parseUncompressed(Buffer.from(slot.shareTagHex,'hex'),'big').value.OmniShareProbe
      wire = value?.type === 'int' && value.value === 193626
    }
    requireThat(wire === wireMarker && (label !== 'untouched' || (!wireMarker && !readMarker)))
    // The original defaults return and install the stack tag. Custom hooks are measurements, not claims.
    if (g.get === FORGE && gate) requireThat(wireMarker === (label === 'marked'))
    if (g.read === FORGE) requireThat(readMarker === wireMarker)
    if (manual) exactManual++
    if (readMarker) retained++
    compared++
  }
  return Object.freeze({ items:count, itemClasses:seenClasses.size, unknownItems, unknownClasses:unknownClasses.size,
    distinctTuples:groups.size, sampledTuples:order.length, defaultShareItems, customInitCapsItems, unresolvedNames:Object.freeze(unresolvedNames),
    vectors:expected.length, compared, blocked, exactManual, retainedMarkers:retained,
    groups:Object.freeze([...groups.values()].map(g=>Object.freeze(g))) })
}
module.exports = { verifyDisenchantItemOwners }
