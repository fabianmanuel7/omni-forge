'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'tetrawear:main'
const VERSION = '1'
const MODS = Object.freeze({
  tetrawear: Object.freeze({ version: '1.0.0', sha256: '5d85e73ac10573d2454bece84cfaf418a00d72e6a9ea9700b49e3ed23f237dd0' }),
  mutil: Object.freeze({ version: '6.3.0', sha256: 'a027af93336e820e95072f3d9d913497e3883f7fa487f1381e42023fcd2ec3c8' })
})
const MAX_ENTRIES = 8192
const MAX_JSON_CHARS = 32767

function readEffects (r) {
  const raw = r.string(MAX_JSON_CHARS * 3)
  if (raw.length > MAX_JSON_CHARS) throw new Error('TetraWear JSON exceeds Java UTF-16 limit')
  let value
  try { value = JSON.parse(raw) } catch { throw new Error('Malformed TetraWear effect JSON') }
  if (!Array.isArray(value)) throw new Error('Expected TetraWear stealth effects array')
  const pending = [[value, 0]]
  let nodes = 0
  while (pending.length) {
    const [element, depth] = pending.pop()
    if (++nodes > 32768 || depth > 32) throw new Error('Exceeded TetraWear JSON structure limit')
    if (typeof element === 'number' && !Number.isFinite(element)) throw new Error('Non-finite TetraWear JSON value')
    if (element && typeof element === 'object') {
      for (const child of Object.values(element)) pending.push([child, depth + 1])
      Object.freeze(element)
    }
  }
  return value
}

function decodeTetraWearClientbound (packet) {
  const r = new Reader(packet)
  const id = r.byte()
  let event
  switch (id) {
    case 1: {
      const directory = r.string(64)
      if (directory !== 'stealth_effects') throw new Error('Unknown TetraWear data directory')
      const count = r.take(4).readInt32BE()
      if (count < 0 || count > MAX_ENTRIES) throw new Error('Invalid TetraWear data entry count')
      const seen = new Set()
      const entries = []
      for (let i = 0; i < count; i++) {
        const resource = r.resource()
        if (seen.has(resource)) throw new Error('Duplicate TetraWear effect resource')
        seen.add(resource)
        entries.push(Object.freeze({ resource, effects: readEffects(r) }))
      }
      event = { kind: 'stealth_effects', directory, entries: Object.freeze(entries) }
      break
    }
    case 2: {
      const current = r.take(8).readDoubleBE()
      if (!Number.isFinite(current)) throw new Error('Non-finite TetraWear energy')
      event = { kind: 'energy', current, cooldown: r.take(4).readInt32BE(), exhausted: r.bool() }
      break
    }
    case 0: case 3: throw new Error('Unexpected serverbound-only TetraWear message')
    default: throw new Error('Unknown TetraWear message discriminator ' + id)
  }
  r.finish()
  return Object.freeze(event)
}

function createTetraWearAdapter () {
  const attached = new WeakSet()
  let stealth = null
  let energy = null
  function resetLevel () { energy = null }
  function resetSession () {
    stealth = null
    energy = null
  }
  const handler = Object.freeze({
    version: VERSION,
    play (packet, client, report = () => {}) {
      const event = decodeTetraWearClientbound(packet)
      if (client && typeof client.on === 'function' && !attached.has(client)) {
        attached.add(client)
        client.on('respawn', resetLevel)
        client.on('end', resetSession)
      }
      if (event.kind === 'energy') {
        energy = event
        report('tetrawear_observed', event)
      } else {
        stealth = event
        report('tetrawear_observed', { kind: event.kind, entries: event.entries.length })
      }
    }
  })
  return Object.freeze({
    handler,
    resetLevel,
    resetSession,
    state: () => Object.freeze({ stealth, energy })
  })
}

module.exports = { CHANNEL, VERSION, MODS, decodeTetraWearClientbound, createTetraWearAdapter }
