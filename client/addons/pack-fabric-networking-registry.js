'use strict'

const { Reader, MAX_PACKET } = require('../codecs')

const DIRECT_REGISTRY_SYNC = 'fabric:registry/sync/direct'
const REGISTRY_JAR_SHA256 = '64be5ac6eb88989e4babc3fdd833aa29de369949b3a4e0ff23c7ccfa2ba0e548'
const MAX_AGGREGATE = 4 * MAX_PACKET
const MAX_ENTRIES = 65536
const MAX_PARTS = 16

function namespace (r) {
  const value = r.string(512)
  if (!/^[a-z0-9_.-]*$/.test(value)) throw new Error('Invalid Fabric registry namespace')
  return value || 'minecraft'
}

function path (r) {
  const value = r.string(512)
  if (!/^[a-z0-9_./-]+$/.test(value)) throw new Error('Invalid Fabric registry path')
  return value
}

function decodeFabricDirectRegistry (payload) {
  if (!Buffer.isBuffer(payload) || !payload.length || payload.length > MAX_AGGREGATE) {
    throw new Error('Invalid Fabric registry aggregate length')
  }
  const r = new Reader(payload.subarray(0, 0))
  r.buffer = payload
  const registries = new Map()
  const registryNamespaces = new Set()
  let remaining = MAX_ENTRIES
  const groups = r.count(256)
  for (let i = 0; i < groups; i++) {
    const registryNamespace = namespace(r)
    if (registryNamespaces.has(registryNamespace)) throw new Error('Duplicate Fabric registry namespace')
    registryNamespaces.add(registryNamespace)
    const registryCount = r.count(256 - registries.size)
    if (!registryCount) throw new Error('Empty Fabric registry namespace')
    for (let j = 0; j < registryCount; j++) {
      const registry = registryNamespace + ':' + path(r)
      if (registries.has(registry)) throw new Error('Duplicate Fabric registry')
      const entries = new Map()
      const ids = new Set()
      const entryGroups = new Set()
      const groupCount = r.count(2048)
      let last = 0
      for (let k = 0; k < groupCount; k++) {
        const ns = namespace(r)
        if (entryGroups.has(ns)) throw new Error('Duplicate Fabric registry entry namespace')
        entryGroups.add(ns)
        const runCount = r.count(remaining)
        if (!runCount) throw new Error('Empty Fabric registry run group')
        for (let run = 0; run < runCount; run++) {
          // Namespace groups need not be globally sorted. Original Java
          // writes signed VarInt deltas and carries last across namespaces.
          const delta = r.count(0xffffffff) | 0
          const length = r.count(remaining)
          const first = last + delta
          if (!length || first < 0 || first + length - 1 > 0x7fffffff) throw new Error('Invalid Fabric registry numeric run')
          remaining -= length
          for (let n = 0; n < length; n++) {
            const name = ns + ':' + path(r)
            const id = first + n
            if (entries.has(name) || ids.has(id)) throw new Error('Duplicate Fabric registry entry or wire ID')
            entries.set(name, id)
            ids.add(id)
          }
          last = first + length - 1
        }
      }
      registries.set(registry, entries)
    }
  }
  r.finish()
  return registries
}

function createFabricDirectRegistryObserver ({ validateEntry } = {}) {
  if (typeof validateEntry !== 'function') throw new Error('Fabric registry observer requires an independent local mapping validator')
  let parts = []
  let bytes = 0
  let lastSummary = null
  function clear () { parts = []; bytes = 0 }
  return Object.freeze({
    observe (payload) {
      try {
        if (!Buffer.isBuffer(payload) || payload.length > MAX_PACKET) throw new Error('Invalid Fabric registry frame limit')
        if (payload.length) {
          bytes += payload.length
          if (bytes > MAX_AGGREGATE || parts.length >= MAX_PARTS) throw new Error('Fabric registry synchronization exceeds limits')
          parts.push(Buffer.from(payload))
          return null
        }
        if (!parts.length) throw new Error('Fabric registry terminator without a preceding body')
        const registries = decodeFabricDirectRegistry(Buffer.concat(parts, bytes))
        clear()
        let entries = 0
        for (const [registry, rows] of registries) {
          for (const [name, id] of rows) {
            if (validateEntry(registry, name, id) !== true) throw new Error('Fabric registry mapping is not independently verified: ' + registry)
            entries++
          }
        }
        lastSummary = Object.freeze({ registries: registries.size, entries })
        return lastSummary
      } catch (error) {
        clear()
        throw error
      }
    },
    state: () => lastSummary,
    reset () { clear(); lastSummary = null }
  })
}

module.exports = { DIRECT_REGISTRY_SYNC, REGISTRY_JAR_SHA256, decodeFabricDirectRegistry, createFabricDirectRegistryObserver }
