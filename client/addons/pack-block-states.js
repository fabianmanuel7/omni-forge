'use strict'

const { RESOURCE, Reader } = require('../codecs')
const REGISTRY = 'minecraft:block'
const MAX_ATLAS = 4 * 1024 * 1024
const MAX_SPARSE = 4096
const PROPERTY = /^[a-z0-9_-]+=[a-z0-9_.-]+$/
const compactAtlases = new WeakSet()

function loadCompactStateAtlas (text) {
  if (typeof text !== 'string' || text.length > 4 * 1024 * 1024) throw new Error('Oversized compact state atlas')
  const doc = JSON.parse(text)
  const { count, runs } = doc
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_ATLAS || !Array.isArray(runs) ||
      runs.length < 1 || runs.length > 50000 || runs[0]?.[0] !== 0 || runs[0]?.[1] !== 'minecraft:air') {
    throw new Error('Invalid compact Java state atlas')
  }
  let previous = -1
  const blocks = []
  const starts = new Uint32Array(runs.length)
  for (const [i, row] of runs.entries()) {
    if (!Array.isArray(row) || row.length !== 2 || !Number.isSafeInteger(row[0]) || row[0] <= previous ||
        row[0] >= count || typeof row[1] !== 'string' || !RESOURCE.test(row[1])) throw new Error('Invalid compact state run')
    previous = starts[i] = row[0]
    blocks.push(Object.freeze({ name: row[1] }))
  }
  const has = id => Number.isSafeInteger(id) && id >= 0 && id < count
  const atlas = Object.freeze({
    size: count, has, values: () => blocks.values(),
    get (id) {
      if (!has(id)) return undefined
      let left = 0; let right = starts.length - 1
      while (left < right) {
        const mid = (left + right + 1) >>> 1
        if (starts[mid] <= id) left = mid
        else right = mid - 1
      }
      return blocks[left]
    }
  })
  compactAtlases.add(atlas)
  return atlas
}

// Packed atlas for a client that observes block names, not full properties.
const BINARY_MAGIC = 'OBA1'
const MAX_NAME_BYTES = 512
const BINARY_CACHE = 128
const atlasUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function loadBinaryStateAtlas (bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > 4 * 1024 * 1024 ||
      bytes.toString('ascii', 0, 4) !== BINARY_MAGIC) throw new Error('Invalid binary state atlas header')
  // Do not retain externally mutable input after validation.
  const payload = Buffer.from(bytes)
  const count = payload.readUInt32LE(4)
  const runCount = payload.readUInt32LE(8)
  if (!count || count > MAX_ATLAS || !runCount || runCount > 50000 || runCount > count ||
      runCount > Math.floor((payload.length - 12) / 7)) throw new Error('Invalid binary state atlas size')
  const starts = new Uint32Array(runCount)
  const names = new Uint32Array(runCount)
  const lengths = new Uint16Array(runCount)
  let current = 12
  for (let i = 0; i < runCount; i++) {
    if (current + 6 > payload.length) throw new Error('Incomplete binary state run')
    const start = payload.readUInt32LE(current)
    const length = payload.readUInt16LE(current + 4)
    current += 6
    if ((i === 0 && start !== 0) || (i > 0 && start <= starts[i - 1]) ||
        start >= count || !length || length > MAX_NAME_BYTES || current + length > payload.length) {
      throw new Error('Invalid binary state run')
    }
    const name = atlasUtf8.decode(payload.subarray(current, current + length))
    if (!RESOURCE.test(name) || (i === 0 && name !== 'minecraft:air')) throw new Error('Invalid binary state name')
    starts[i] = start; names[i] = current; lengths[i] = length
    current += length
  }
  if (current !== payload.length) throw new Error('Trailing binary state atlas bytes')
  const cache = new Map()
  const row = index => Object.freeze({ name: atlasUtf8.decode(payload.subarray(names[index], names[index] + lengths[index])) })
  const has = id => Number.isSafeInteger(id) && id >= 0 && id < count
  const atlas = Object.freeze({
    size: count, has,
    * values () { for (let i = 0; i < runCount; i++) yield row(i) },
    get (id) {
      if (!has(id)) return undefined
      let left = 0; let right = starts.length - 1
      while (left < right) {
        const mid = (left + right + 1) >>> 1
        if (starts[mid] <= id) left = mid
        else right = mid - 1
      }
      const hit = cache.get(left)
      if (hit !== undefined) return hit
      const next = row(left)
      cache.set(left, next)
      if (cache.size > BINARY_CACHE) cache.delete(cache.keys().next().value)
      return next
    }
  })
  compactAtlases.add(atlas)
  return atlas
}

function decodeSectionUpdates (buffer) {
  const r = new Reader(buffer)
  const signed = (bits, n) => Number(BigInt.asIntN(bits, n))
  const section = r.take(8).readBigUInt64BE()
  const chunkCoordinates = { x: signed(22, section >> 42n), z: signed(22, section >> 20n), y: signed(20, section) }
  const records = r.list(p => {
    let v = 0
    for (let i = 0; i <= 5; i++) {
      const part = p.byte()
      v += (part & 127) * (2 ** (7 * i))
      if (!(part & 128)) {
        if ((i > 0 && part === 0) || v >= MAX_ATLAS * 4096) throw new Error('Invalid section VarLong')
        return v
      }
    }
    throw new Error('Oversized section VarLong')
  }, 4096)
  r.finish()
  return { chunkCoordinates, records }
}

function loadStateAtlas (text) {
  if (typeof text !== 'string' || text.length > 64 * 1024 * 1024) throw new Error('Invalid block-state atlas')
  const ids = new Map()
  for (const line of text.split(/\r?\n/)) {
    if (line === '') continue
    const fields = line.split('\t')
    if (fields.length !== 3 || !/^\d+$/.test(fields[0]) || !RESOURCE.test(fields[1])) throw new Error('Invalid block-state row')
    const stateId = Number(fields[0])
    const values = fields[2] === '' ? [] : fields[2].split(',')
    if (stateId >= MAX_ATLAS || ids.has(stateId) || values.length > 64 || values.some(x => !PROPERTY.test(x))) {
      throw new Error('Invalid block-state identifier or property')
    }
    const entries = values.map(x => x.split('='))
    if (new Set(entries.map(([k]) => k)).size !== entries.length) throw new Error('Duplicate block-state property')
    ids.set(stateId, Object.freeze({ name: fields[1], properties: Object.freeze(Object.fromEntries(entries)) }))
  }
  if (ids.size === 0 || ids.get(0)?.name !== 'minecraft:air') throw new Error('Missing block-state atlas base')
  return ids
}

function createBlockDeltaObserver (atlas, expectedAliases = new Map()) {
  if (!(atlas instanceof Map) && !compactAtlases.has(atlas)) throw new Error('Expected verified Java state atlas')
  if (atlas.size > MAX_ATLAS) throw new Error('Oversized state atlas')
  const changes = new Map()
  const chunkKey = row => Math.floor(row.x / 16) + ',' + Math.floor(row.z / 16)
  const coordKey = ({ x, y, z }) => x + ',' + y + ',' + z
  let installed = false
  function application (x, y, z, stateId) {
    if (![x, y, z].every(Number.isSafeInteger) || !atlas.has(stateId)) throw new Error('Unmapped block delta state ' + stateId)
    return { x, y, z, stateId, ...atlas.get(stateId) }
  }
  function add (row) {
    const key = coordKey(row)
    changes.delete(key)
    changes.set(key, row)
    if (changes.size > MAX_SPARSE) changes.delete(changes.keys().next().value)
  }
  function eraseChunk (x, z) {
    const key = x + ',' + z
    for (const [position, row] of changes) if (chunkKey(row) === key) changes.delete(position)
  }
  function install (snapshot, client) {
    if (installed || !snapshot || snapshot.aliases.size !== expectedAliases.size ||
        snapshot.overrides.size || snapshot.blocked.length) throw new Error('Unsupported Forge block mapping')
    const ids = new Map()
    const identifiers = new Map()
    for (const [name, id] of snapshot.entries) {
      if (!RESOURCE.test(name) || !Number.isSafeInteger(id) || id < 0 || ids.has(id)) throw new Error('Invalid block registry entry')
      ids.set(id, name); identifiers.set(name, id)
    }
    for (const [legacy, canonical] of snapshot.aliases) {
      if (expectedAliases.get(legacy) !== canonical || identifiers.has(legacy) ||
          !identifiers.has(canonical) || snapshot.aliases.has(canonical)) throw new Error('Unexpected Forge block alias')
      identifiers.set(legacy, identifiers.get(canonical))
    }
    for (const row of atlas.values()) if (!identifiers.has(row.name)) throw new Error('Block atlas disagrees with Forge snapshot: ' + row.name)
    installed = true
    const major = '1.20'
    const current = client.customPackets?.[major] ?? {}
    const wireTypes = current.play?.toClient?.types ?? {}
    if (Object.hasOwn(wireTypes, 'packet_multi_block_change')) throw new Error('Conflicting section update reader')
    client.customPackets = {
      ...client.customPackets, [major]: {
        ...current, play: { ...current.play, toClient: { ...current.play?.toClient,
          types: { ...wireTypes, packet_multi_block_change: ['container', [{ name: 'body', type: 'restBuffer' }]] }
        } }
      }
    }
    const guard = fn => packet => { try { fn(packet) } catch (err) { client.emit('error', err) } }
    client.on('block_change', guard(packet => add(application(packet.location.x, packet.location.y, packet.location.z, packet.type))))
    client.on('multi_block_change', guard(message => {
      const packet = Buffer.isBuffer(message.body) ? decodeSectionUpdates(message.body) : message
      const { x, y, z } = packet.chunkCoordinates
      if (![x, y, z].every(Number.isInteger) || !Array.isArray(packet.records) || packet.records.length > 4096) throw new Error('Invalid block-change section')
      const rows = packet.records.map(rec => {
        if (!Number.isSafeInteger(rec) || rec < 0 || rec >= MAX_ATLAS * 4096) throw new Error('Invalid packed section state')
        return application(x * 16 + ((rec >>> 8) & 15), y * 16 + (rec & 15), z * 16 + ((rec >>> 4) & 15), Math.floor(rec / 4096))
      })
      rows.forEach(add)
    }))
    client.on('unload_chunk', packet => eraseChunk(packet.chunkX, packet.chunkZ))
    client.on('map_chunk', packet => eraseChunk(packet.x, packet.z))
    client.on('respawn', () => changes.clear())
    return { ids, identifiers, aliases: new Map(snapshot.aliases) }
  }
  return { install, get: (x, y, z) => changes.get(coordKey({ x, y, z })), count: () => changes.size }
}
module.exports = { REGISTRY, loadStateAtlas, loadCompactStateAtlas, loadBinaryStateAtlas, decodeSectionUpdates, createBlockDeltaObserver }
