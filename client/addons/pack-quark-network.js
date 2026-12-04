'use strict'

const { Reader } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const CHANNEL = 'quark:main'
const VERSION = '4'
const MOD_VERSION = '4.0-462'
const JAR_SHA256 = 'c90b96f049d92825c4a103721988c80d72e5ad380d17be46a0f53e114874c478'
const MAX_COMPONENT_NODES = 4096
const MAX_COMPONENT_DEPTH = 32
const CLIENTBOUND = Object.freeze({ 13: 'variant_restore', 14: 'emote', 15: 'trident_update', 16: 'item_shared' })

function utf (r, max) {
  const decoded = r.string(max * 3)
  if (decoded.length > max) throw new Error('Oversized Quark string')
  return decoded
}

function uuid (r) {
  const hex = r.take(16).toString('hex')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function component (r) {
  const parsed = JSON.parse(utf(r, 262144))
  if (typeof parsed !== 'string' && (parsed === null || typeof parsed !== 'object')) {
    throw new Error('Invalid Quark chat component')
  }
  const work = [[parsed, 0]]
  let count = 1
  while (work.length) {
    const [value, depth] = work.pop()
    if (depth > MAX_COMPONENT_DEPTH) throw new Error('Quark chat component depth limit')
    if (value && typeof value === 'object') {
      const values = Object.values(value)
      count += values.length
      if (count > MAX_COMPONENT_NODES) throw new Error('Quark chat component node limit')
      for (const child of values) work.push([child, depth + 1])
      Object.freeze(value)
    }
  }
  // Retain presentation data only. Do not render, evaluate or act on events.
  return parsed
}

function stack (r) {
  const parsed = readForgeSlot(r.buffer, r.pos)
  r.take(parsed.size)
  return parsed.value
}

function decodeQuarkClientbound (packet) {
  const r = new Reader(packet)
  const id = r.byte()
  const kind = CLIENTBOUND[id]
  let result
  switch (id) {
    case 13:
      result = { kind, variant: utf(r, 32767) }
      break
    case 14:
      result = { kind, emote: utf(r, 32767), playerUuid: uuid(r), tier: r.take(4).readInt32BE() }
      break
    case 15:
      // Zeta sorts public fields by name: stack comes before tridentID.
      result = { kind, stack: stack(r), entityId: r.take(4).readInt32BE() }
      break
    case 16:
      // senderName is a vanilla 1.20.1 JSON component, before senderUuid.
      result = { kind, senderName: component(r), senderUuid: uuid(r), stack: stack(r) }
      break
    default:
      throw new Error('Unsupported Quark clientbound discriminator ' + id)
  }
  r.finish()
  return result
}

function createQuarkNetworkObserver () {
  const latest = new Map()
  let observed = 0
  const handler = Object.freeze({
    version: VERSION,
    play (payload, _client, report = () => {}) {
      const event = decodeQuarkClientbound(payload)
      latest.set(event.kind, event)
      observed++
      report('quark_clientbound_observed', { kind: event.kind, observed })
    }
  })
  return Object.freeze({
    handler,
    state: () => ({
      observed,
      latest: new Map([...latest.entries()].map(([key, data]) => [
        key, { ...data, ...(data.stack ? { stack: { ...data.stack, nbt: data.stack.nbt && Buffer.from(data.stack.nbt) } } : {}) }
      ]))
    })
  })
}

module.exports = { CHANNEL, VERSION, MOD_VERSION, JAR_SHA256, CLIENTBOUND, decodeQuarkClientbound, createQuarkNetworkObserver }
