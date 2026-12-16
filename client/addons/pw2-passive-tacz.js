'use strict'

const { gunzipSync } = require('node:zlib')
const { Reader, RESOURCE, MAX_PACKET } = require('../codecs')
const { readField } = require('./pw2-passive-wire')
const { createPw2TaCzMappedInspector } = require('./pw2-tacz-data')
const { CHANNEL, VERSION, inspectPw2TaCzClockFrame,
  createPw2TaCzStartupTransferObserver } = require('./pw2-tacz-startup')

// 1.2.0-hotfix: ServerMessageSyncGunPack.readCache and DataType.values().
// PW2 9.3.0 stock: 27,493 compressed / 206,665 raw. Bound this idle client's
// private cache well below the original 64 MiB transfer ceiling.
const TYPES = 15
const MAX_ENTRIES = 8192
const MAX_ENTITIES = 2048
const utf = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function decodeCache (compressed, size) {
  const { buffer, engine } = gunzipSync(compressed, { info: true, maxOutputLength: size })
  if (engine.bytesWritten !== compressed.length || buffer.length !== size) {
    throw new Error('Inconsistent PW2 TaCZ GZIP length')
  }
  const r = new Reader(buffer)
  const groups = r.count(TYPES)
  const cache = new Map()
  let entries = 0
  for (let i = 0; i < groups; i++) {
    const type = r.count(TYPES - 1)
    if (cache.has(type)) throw new Error('Duplicate PW2 TaCZ cache type')
    const count = r.count(MAX_ENTRIES - entries)
    if (count > (buffer.length - r.pos) / 2) throw new Error('Invalid PW2 TaCZ resource count')
    const rows = new Map()
    for (let j = 0; j < count; j++) {
      const name = utf.decode(r.bytes(512))
      if (!RESOURCE.test(name) || rows.has(name)) throw new Error('Invalid or duplicate PW2 TaCZ resource')
      // Inert strings only. No files, evaluation, network or callbacks.
      rows.set(name, utf.decode(r.bytes(MAX_PACKET)))
    }
    entries += count
    cache.set(type, rows)
  }
  r.finish()
  return { cache, entries }
}

// ID 38 is a clientbound 27-row menu snapshot, not a user action. Item
// metadata is represented by the same bounded structural view as other PW2 menus.
function containerSnapshot (frame) {
  const r = new Reader(frame)
  if (r.byte() !== 38) throw new Error('Unexpected PW2 TaCZ container packet')
  const containerId = readField(r, 'v')
  const capacity = r.count(0x7fffffff)
  const used = readField(r, 'l')
  if (used < 0n) throw new Error('Invalid PW2 TaCZ container usage')
  const rows = r.list(r => {
    const id = r.count(0x7fffffff)
    const sample = readField(r, 'I')
    const count = readField(r, 'l')
    const remaining = readField(r, 'l')
    if (!sample?.item || sample.count <= 0 || count <= 0n || remaining < 0n) {
      throw new Error('Invalid PW2 TaCZ container entry')
    }
    if (sample.data) Object.freeze(sample.data)
    return Object.freeze({ id, sample: Object.freeze(sample), count, remaining })
  }, 27)
  r.finish()
  return Object.freeze({ containerId, capacity, used, rows: Object.freeze(rows) })
}

function createTaczProjection () {
  const transfer = createPw2TaCzStartupTransferObserver()
  const origin = process.hrtime.bigint()
  const entities = new Map()
  let cache = new Map()
  let parts = []
  let installed, inspectEntity, baseTimestamp, container
  let closed = false

  function resetTransfer () {
    transfer.clear()
    parts = []
  }

  function assets (frame) {
    try {
      const part = transfer.observe(CHANNEL, VERSION, 'PLAY_TO_CLIENT', frame)
      if (part.uncompressedSize > MAX_PACKET || part.compressedSize > MAX_PACKET + 65536) {
        throw new Error('PW2 TaCZ asset transfer exceeds local memory limit')
      }
      if (part.index === 0) parts = []
      const body = frame.subarray(frame.length - part.partBytes)
      if (!part.allPartsObserved) {
        parts.push(Buffer.from(body))
        return { event: part }
      }
      const compressed = parts.length ? Buffer.concat([...parts, body], part.compressedSize) : body
      resetTransfer()
      const next = decodeCache(compressed, part.uncompressedSize)
      cache = next.cache
      return { event: { ...part, groups: cache.size, entries: next.entries } }
    } catch (err) {
      resetTransfer()
      throw err
    }
  }

  function entityData (frame, mapping) {
    if (inspectEntity && installed !== mapping) throw new Error('Changed PW2 TaCZ LOGIN mapping')
    if (!inspectEntity) {
      inspectEntity = createPw2TaCzMappedInspector(mapping)
      installed = mapping
    }
    const { entityId, entries } = inspectEntity(CHANNEL, frame)
    if (entries.length) {
      const next = { ...entities.get(entityId) }
      for (const { key, value } of entries) {
        if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Nonfinite PW2 TaCZ entity data')
        next[key] = value
      }
      // Only the most recently updated entities are needed by an idle client.
      entities.delete(entityId)
      if (entities.size >= MAX_ENTITIES) entities.delete(entities.keys().next().value)
      entities.set(entityId, Object.freeze(next))
    }
    return { event: { type: 'tacz-entity-data', entries: entries.length } }
  }

  return Object.freeze({
    read (frame, mapping) {
      if (closed) throw new Error('PW2 TaCZ projection closed')
      if (!Buffer.isBuffer(frame) || !frame.length) throw new Error('Invalid PW2 TaCZ PLAY frame')
      if (frame[0] === 22) return entityData(frame, mapping)
      if (frame[0] === 23) return assets(frame)
      if (frame[0] === 38) {
        container = containerSnapshot(frame)
        return { event: { type: 'tacz-container', entries: container.rows.length } }
      }
      if (frame[0] !== 31) throw new Error('Unexpected clientbound PW2 TaCZ startup packet')
      const event = inspectPw2TaCzClockFrame(CHANNEL, VERSION, 'PLAY_TO_CLIENT', frame)
      // GunTime.nowMillis(): local monotonic epoch + 100 s, never serialized.
      baseTimestamp = 100000 + Number((process.hrtime.bigint() - origin) / 1000000n)
      return { event, reply: Buffer.from([32]) }
    },
    entity: id => entities.get(id),
    resource: (type, name) => cache.get(type)?.get(name),
    get container () { return container },
    get baseTimestamp () { return baseTimestamp },
    close () {
      closed = true
      resetTransfer()
      cache.clear()
      entities.clear()
      installed = inspectEntity = baseTimestamp = container = undefined
    }
  })
}

module.exports = { createTaczProjection }
