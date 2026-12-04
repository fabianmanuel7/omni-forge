'use strict'

const { Reader } = require('../codecs')

const GECKOLIB_CHANNEL = 'geckolib:main'
const GECKOLIB_VERSION = '1'
const GECKOLIB_JAR_SHA256 = 'c04abba4fd354dd8c0e8a732f1f05f4dca893d2e1d962b2ab128bbd411478747'
const MAX_PLAY_PAYLOAD = 128 * 1024
const signedInt = r => r.count(0xffffffff) | 0
const label = r => r.string(512)
const loopTypes = new Map([['play_once', 'play_once'], ['false', 'play_once'],
  ['loop', 'loop'], ['true', 'loop'], ['hold_on_last_frame', 'hold_on_last_frame']])
const directions = new Set(['down', 'up', 'north', 'south', 'west', 'east'])
const packets = Object.freeze([
  ['singleton', 'data'], ['singleton', 'trigger'], ['singleton', 'stop_trigger'],
  ['entity', 'data'], ['entity', 'trigger'], ['entity', 'stop_trigger'],
  ['block_entity', 'data'], ['block_entity', 'trigger'], ['block_entity', 'stop_trigger'],
  ['singleton', 'play'], ['singleton', 'stop'], ['entity', 'play'], ['entity', 'stop'],
  ['block_entity', 'play'], ['block_entity', 'stop']
])

function signedLong (r) {
  let value = 0n
  for (let i = 0; i < 10; i++) {
    const b = r.byte()
    if (i === 9 && b > 1) throw new Error('Invalid GeckoLib VarLong')
    value |= BigInt(b & 127) << BigInt(7 * i)
    if (b < 128) {
      if (i && !b) throw new Error('Noncanonical GeckoLib VarLong')
      return BigInt.asIntN(64, value)
    }
  }
  throw new Error('Oversized GeckoLib VarLong')
}

function blockPos (r) {
  const b = r.take(8).readBigUInt64BE()
  return { x: Number(BigInt.asIntN(26, b >> 38n)), y: Number(BigInt.asIntN(12, b)),
    z: Number(BigInt.asIntN(26, b >> 12n)) }
}

function ticketValue (r, ticket) {
  switch (ticket) {
    case 'geckolib:anim_state':
    case 'geckolib:use_ticks': return signedInt(r)
    case 'geckolib:anim': return r.string(2048)
    case 'geckolib:active':
    case 'geckolib:open':
    case 'geckolib:closed': return r.bool()
    case 'geckolib:direction': {
      const value = label(r)
      // The real Direction writer calls toString() (lowercase); in this exact
      // GeckoLib version the Java enum decoder calls valueOf() (uppercase).
      // Observe the actual wire value without claiming Java round-trip fidelity.
      if (!directions.has(value.toLowerCase()) || (value !== value.toLowerCase() && value !== value.toUpperCase())) {
        throw new Error('Unknown GeckoLib direction value')
      }
      return value
    }
    default: throw new Error('Unsupported GeckoLib data ticket')
  }
}

function stage (r) {
  const name = label(r)
  const wireLoop = label(r)
  if (!loopTypes.has(wireLoop)) throw new Error('Unsupported GeckoLib animation loop type')
  return { name, wireLoop, loop: loopTypes.get(wireLoop), additionalTicks: signedInt(r) }
}

function decodePackGeckoLibPlay (payload) {
  if (!Buffer.isBuffer(payload) || payload.length > MAX_PLAY_PAYLOAD) throw new Error('Invalid GeckoLib play packet length')
  const r = new Reader(payload)
  const id = r.byte()
  const packet = packets[id]
  if (!packet) throw new Error('Unknown GeckoLib packet discriminator')
  const [targetType, kind] = packet
  let target
  if (targetType === 'singleton') target = { type: targetType, syncableId: label(r), instanceId: signedLong(r).toString() }
  else if (targetType === 'entity') target = { type: targetType, entityId: signedInt(r), replaced: kind === 'data' ? false : r.bool() }
  else target = { type: targetType, ...blockPos(r) }

  let body
  switch (kind) {
    case 'data': {
      const ticket = label(r)
      body = { ticket, value: ticketValue(r, ticket) }
      break
    }
    case 'trigger':
    case 'stop_trigger': body = { controller: label(r), animation: label(r) }; break
    case 'play': body = { stages: r.list(stage, 128) }; break
    case 'stop': body = { animation: label(r) }; break
  }
  r.finish()
  return { id, kind, target, ...body }
}

function freezeEvent (event) {
  Object.freeze(event.target)
  if (event.stages) {
    for (const value of event.stages) Object.freeze(value)
    Object.freeze(event.stages)
  }
  return Object.freeze(event)
}

function createPackGeckoLibObserver ({ maxEntries = 128, maxPayloadBytes = MAX_PLAY_PAYLOAD } = {}) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 1024 ||
      !Number.isSafeInteger(maxPayloadBytes) || maxPayloadBytes < 1 || maxPayloadBytes > 1024 * 1024) {
    throw new Error('Invalid GeckoLib observer limits')
  }
  const received = new Map()
  let totalBytes = 0
  function observe (payload) {
    // Parse before changing state so unknown/invalid data cannot replace a good event.
    const event = freezeEvent(decodePackGeckoLibPlay(payload))
    const group = event.kind === 'data' ? ['data', event.ticket]
      : event.kind === 'trigger' || event.kind === 'stop_trigger' ? ['trigger_request', event.controller]
        : ['stateless_request']
    const key = JSON.stringify([event.target, group])
    const old = received.get(key)
    if (old) {
      totalBytes -= old.bytes
      received.delete(key)
    }
    if (payload.length <= maxPayloadBytes) {
      received.set(key, { event, bytes: payload.length })
      totalBytes += payload.length
      while (received.size > maxEntries || totalBytes > maxPayloadBytes) {
        const oldest = received.keys().next().value
        totalBytes -= received.get(oldest).bytes
        received.delete(oldest)
      }
    }
    return event
  }
  return Object.freeze({ observe, snapshot: () => Object.freeze(Array.from(received.values(), record => record.event)),
    reset: () => { received.clear(); totalBytes = 0 } })
}

module.exports = { GECKOLIB_CHANNEL, GECKOLIB_VERSION, GECKOLIB_JAR_SHA256,
  decodePackGeckoLibPlay, createPackGeckoLibObserver }
