'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'geckolib:main'
const VERSION = '2'
const MOD_SHA256 = '6a7b96faf47ff6f925a0934795a3a61fca098fb82881f5be5b48bb6e18ab4019'
const MAX_PLAY_BYTES = 4096
const MAX_LABEL_BYTES = 512
const MAX_STAGES = 64
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// The proven receive-only subset of the exact 4.8.6 SimpleChannel ordering.
// Custom data tickets (0/3/6) are deliberately not treated as generic data.
const PACKETS = [
  null, ['singleton', 'trigger'], ['singleton', 'stop_trigger'],
  null, ['entity', 'trigger'], ['entity', 'stop_trigger'],
  null, ['block_entity', 'trigger'], ['block_entity', 'stop_trigger'],
  ['singleton', 'play'], ['singleton', 'stop'],
  ['entity', 'play'], ['entity', 'stop'],
  ['block_entity', 'play'], ['block_entity', 'stop']
]
const SUPPORTED_IDS = Object.freeze(PACKETS.flatMap((packet, id) => packet ? [id] : []))
const LOOPS = new Map([
  ['default', 'default'],
  ['play_once', 'play_once'], ['false', 'play_once'],
  ['loop', 'loop'], ['true', 'loop'],
  ['hold_on_last_frame', 'hold_on_last_frame']
])

const label = r => decoder.decode(r.bytes(MAX_LABEL_BYTES))
const s32 = r => r.count(0xffffffff) | 0

function s64 (r) {
  let value = 0n
  for (let i = 0; i < 10; i++) {
    const byte = r.byte()
    if (i === 9 && byte > 1) throw new Error('Invalid GeckoLib VarLong')
    value |= BigInt(byte & 0x7f) << BigInt(i * 7)
    if (byte < 128) {
      if (i !== 0 && byte === 0) throw new Error('Noncanonical GeckoLib VarLong')
      // A lossless decimal string is safe to pass through JSON reporting.
      return BigInt.asIntN(64, value).toString()
    }
  }
  throw new Error('Invalid GeckoLib VarLong')
}

function blockPos (r) {
  const packed = r.take(8).readBigUInt64BE()
  return {
    x: Number(BigInt.asIntN(26, packed >> 38n)),
    y: Number(BigInt.asIntN(12, packed)),
    z: Number(BigInt.asIntN(26, packed >> 12n))
  }
}

function stage (r) {
  const name = label(r)
  const wireLoop = label(r)
  if (!LOOPS.has(wireLoop)) throw new Error('Unsupported GeckoLib animation loop')
  return Object.freeze({ name, wireLoop, loop: LOOPS.get(wireLoop), additionalTicks: s32(r) })
}

function decodePw2GeckoLibPlay (payload) {
  if (!Buffer.isBuffer(payload) || payload.length < 2 || payload.length > MAX_PLAY_BYTES) {
    throw new Error('Invalid GeckoLib PLAY payload length')
  }
  const r = new Reader(payload)
  const id = r.byte()
  const packet = PACKETS[id]
  if (!packet) throw new Error('Unsupported GeckoLib PLAY discriminator')
  const [type, kind] = packet
  let target
  switch (type) {
    case 'singleton':
      target = { type, syncableId: label(r), instanceId: s64(r) }
      break
    case 'entity':
      target = { type, entityId: s32(r), replaced: r.bool() }
      break
    case 'block_entity':
      target = { type, ...blockPos(r) }
      break
  }

  let body
  if (kind === 'trigger' || kind === 'stop_trigger') {
    // Preserve empty wire selectors; their interpretation varies by the
    // installed caller. A headless observation does not run animation code.
    body = { controller: label(r), animation: label(r) }
  } else if (kind === 'play') {
    body = { stages: Object.freeze(r.list(stage, MAX_STAGES)) }
  } else {
    body = { animation: label(r) }
  }
  r.finish()
  return Object.freeze({ id, kind, target: Object.freeze(target), ...body })
}

module.exports = { CHANNEL, VERSION, MOD_SHA256, MAX_PLAY_BYTES, SUPPORTED_IDS, decodePw2GeckoLibPlay }
