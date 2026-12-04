'use strict'

const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { RESOURCE } = require('../codecs')

const REGISTRY = 'minecraft:block_entity_type'
const TYPE_COUNT = 321
const REGISTRY_SHA256 = 'd0a6583862e79bdfb3724cef445f839c577e8349e0a258fc3e6bf903896785ba'
const PACKET_IDS = Object.freeze({ tile_entity_data: 0x08, unload_chunk: 0x1e, map_chunk: 0x24, respawn: 0x41 })
const LIMITS = Object.freeze({
  tagDepth: 32,
  tagNodes: 16384,
  tagBytes: 128 * 1024,
  chunkEntries: 1024,
  chunkBytes: 2 * 1024 * 1024,
  retainedChunks: 128,
  retainedEntries: 4096,
  retainedBytes: 8 * 1024 * 1024
})

function packBlockEntityTypes () {
  const file = readFileSync(join(__dirname, 'pack-block-entities.tsv'))
  if (createHash('sha256').update(file).digest('hex') !== REGISTRY_SHA256) throw new Error('Bad block entity registry fingerprint')
  const rows = file.toString('utf8').trimEnd().split('\n')
  if (rows.length !== TYPE_COUNT) throw new Error('Bad block entity registry count')
  const seen = new Set()
  return new Map(rows.map((row, index) => {
    const [id, key, ...rest] = row.split('\t')
    if (rest.length || id !== String(index) || !RESOURCE.test(key) || seen.has(key)) {
      throw new Error('Invalid block entity registry mapping')
    }
    seen.add(key)
    return [index, key]
  }))
}

function integer (v, lo, hi, field) {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new Error('Invalid block entity ' + field)
  return v
}
const word = (v, field) => integer(v, -0x80000000, 0x7fffffff, field)
const chunkCoordinate = v => integer(v, -0x200000, 0x1fffff, 'chunk coordinate')
const horizontal = v => integer(v, -0x2000000, 0x1ffffff, 'coordinate')
const height = v => integer(v, -0x8000, 0x7fff, 'height')
const plain = v => v && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)

function copyBlockEntityTag (value) {
  if (value === undefined || value === null) return { value: null, bytes: 0 }
  if (!plain(value) || value.type !== 'compound' || typeof value.name !== 'string') {
    throw new Error('Invalid block entity NBT root')
  }
  let bytes = 0
  let nodes = 0
  function account (count) {
    bytes += count
    if (bytes > LIMITS.tagBytes) throw new Error('Block entity NBT byte limit')
  }
  function string (str) {
    if (typeof str !== 'string' || str.length > 65535) throw new Error('Invalid block entity NBT string')
    account(16 + Math.max(Buffer.byteLength(str), str.length * 2))
    return str
  }
  function pair (v) {
    if (typeof v === 'bigint' && BigInt.asIntN(64, v) === v) {
      v = [Number(BigInt.asIntN(32, v >> 32n)), Number(BigInt.asIntN(32, v))]
    }
    if (!Array.isArray(v) || v.length !== 2) throw new Error('Invalid block entity NBT long')
    return Object.freeze([word(v[0], 'NBT high word'), word(v[1], 'NBT low word')])
  }
  function array (raw, width, copy) {
    if (!Array.isArray(raw) || raw.length > LIMITS.tagNodes) throw new Error('Invalid block entity NBT array')
    account(24 + raw.length * width)
    const output = new Array(raw.length)
    for (let i = 0; i < output.length; i++) output[i] = copy(raw[i])
    return Object.freeze(output)
  }
  function read (type, raw, depth) {
    if (++nodes > LIMITS.tagNodes || depth > LIMITS.tagDepth) throw new Error('Block entity NBT nesting/node limit')
    account(24)
    switch (type) {
      case 'byte': return integer(raw, -128, 127, 'NBT byte')
      case 'short': return height(raw)
      case 'int': return word(raw, 'NBT int')
      case 'long': return pair(raw)
      case 'float':
      case 'double':
        if (typeof raw !== 'number') throw new Error('Invalid block entity NBT floating point')
        return raw
      case 'string': return string(raw)
      case 'byteArray': return array(raw, 8, v => integer(v, -128, 127, 'NBT byte'))
      case 'intArray': return array(raw, 8, v => word(v, 'NBT int'))
      case 'longArray': return array(raw, 40, pair)
      case 'list': {
        if (!plain(raw) || !Array.isArray(raw.value)) throw new Error('Invalid block entity NBT list')
        if (!['end', 'byte', 'short', 'int', 'long', 'float', 'double', 'byteArray', 'string', 'list', 'compound', 'intArray', 'longArray'].includes(raw.type) ||
            (raw.type === 'end' && raw.value.length)) throw new Error('Invalid block entity NBT list type')
        return Object.freeze({ type: raw.type, value: array(raw.value, 8, v => read(raw.type, v, depth + 1)) })
      }
      case 'compound': {
        if (!plain(raw)) throw new Error('Invalid block entity NBT compound')
        const compound = Object.create(null)
        for (const key in raw) {
          if (!Object.hasOwn(raw, key)) throw new Error('Invalid inherited block entity NBT key')
          const entry = raw[key]
          if (!plain(entry)) throw new Error('Invalid block entity NBT entry')
          string(key)
          compound[key] = Object.freeze({ type: entry.type, value: read(entry.type, entry.value, depth + 1) })
        }
        return Object.freeze(compound)
      }
      default: throw new Error('Unknown block entity NBT type')
    }
  }

  const copy = Object.freeze({ name: string(value.name), type: 'compound', value: read('compound', value.value, 0) })
  return { value: copy, bytes }
}

const chunkKey = (x, z) => x + ',' + z
const positionKey = (x, y, z) => x + ',' + y + ',' + z

function createPackBlockEntityObserver ({ types = packBlockEntityTypes() } = {}) {
  if (!(types instanceof Map) || types.size > 4096) throw new Error('Invalid block entity type mapping')
  types = new Map(types)
  for (const [id, name] of types) {
    integer(id, 0, 0x7fffffff, 'type ID')
    if (typeof name !== 'string' || !RESOURCE.test(name)) throw new Error('Invalid block entity type name')
  }

  const chunks = new Map()
  let retainedEntries = 0
  let retainedBytes = 0

  function entry (x, y, z, id, nbt, source) {
    const typeId = integer(id, 0, 0x7fffffff, 'type ID')
    const type = types.get(typeId)
    if (type === undefined) throw new Error('Unknown block entity type ID ' + typeId)
    const tag = copyBlockEntityTag(nbt)
    return { value: Object.freeze({ x, y, z, typeId, type, source, tag: tag.value }), bytes: 96 + tag.bytes }
  }
  function remove (key) {
    const previous = chunks.get(key)
    if (previous) {
      chunks.delete(key)
      retainedEntries -= previous.entries.size
      retainedBytes -= previous.bytes
    }
  }
  function install (key, entries, bytes) {
    if (entries.size > LIMITS.chunkEntries || bytes > LIMITS.chunkBytes) throw new Error('Block entity chunk observation limit')
    remove(key)
    if (!entries.size) return
    chunks.set(key, { entries, bytes })
    retainedEntries += entries.size
    retainedBytes += bytes
    while (chunks.size > LIMITS.retainedChunks || retainedEntries > LIMITS.retainedEntries || retainedBytes > LIMITS.retainedBytes) {
      remove(chunks.keys().next().value)
    }
  }

  function observe (name, packet) {
    if (!Object.hasOwn(PACKET_IDS, name)) return false
    if (name === 'respawn') {
      chunks.clear()
      retainedEntries = 0
      retainedBytes = 0
      return true
    }
    if (!plain(packet)) throw new Error('Invalid block entity observation packet')
    if (name === 'unload_chunk') {
      remove(chunkKey(chunkCoordinate(packet.chunkX), chunkCoordinate(packet.chunkZ)))
    } else if (name === 'map_chunk') {
      const cx = chunkCoordinate(packet.x)
      const cz = chunkCoordinate(packet.z)
      if (!Array.isArray(packet.blockEntities) || packet.blockEntities.length > LIMITS.chunkEntries) {
        throw new Error('Invalid block entity chunk count')
      }
      const entries = new Map()
      let bytes = 0
      for (const row of packet.blockEntities) {
        if (!plain(row)) throw new Error('Invalid block entity chunk row')
        const x = cx * 16 + integer(row.x, 0, 15, 'local X')
        const z = cz * 16 + integer(row.z, 0, 15, 'local Z')
        const y = height(row.y)
        const key = positionKey(x, y, z)
        if (entries.has(key)) throw new Error('Duplicate chunk block entity position')
        const observed = entry(x, y, z, row.type, row.nbtData, name)
        bytes += observed.bytes
        if (bytes > LIMITS.chunkBytes) throw new Error('Block entity chunk observation limit')
        entries.set(key, observed)
      }
      install(chunkKey(cx, cz), entries, bytes)
    } else {
      if (!plain(packet.location)) throw new Error('Invalid block entity position')
      const x = horizontal(packet.location.x)
      const y = integer(packet.location.y, -2048, 2047, 'height')
      const z = horizontal(packet.location.z)
      const key = chunkKey(Math.floor(x / 16), Math.floor(z / 16))
      const pos = positionKey(x, y, z)
      const observed = entry(x, y, z, packet.action, packet.nbtData, name)
      const previous = chunks.get(key)
      const entries = new Map(previous?.entries)
      const bytes = (previous?.bytes ?? 0) - (entries.get(pos)?.bytes ?? 0) + observed.bytes
      entries.set(pos, observed)
      install(key, entries, bytes)
    }
    return true
  }

  function get (x, y, z) {
    x = horizontal(x)
    y = height(y)
    z = horizontal(z)
    return chunks.get(chunkKey(Math.floor(x / 16), Math.floor(z / 16)))?.entries.get(positionKey(x, y, z))?.value
  }

  return Object.freeze({
    observe,
    get,
    stats: () => ({ chunks: chunks.size, entries: retainedEntries, estimatedBytes: retainedBytes })
  })
}

module.exports = { REGISTRY, REGISTRY_SHA256, TYPE_COUNT, PACKET_IDS, LIMITS, packBlockEntityTypes, createPackBlockEntityObserver }
