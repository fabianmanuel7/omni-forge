'use strict'

const { Reader } = require('../codecs')
const { decodePw2TaCzEntityMapping } = require('./pw2-tacz-entity-sync')

const CHANNEL = 'tacz:network'
const VERSION = '1.0.14'
const ID = 22
// 1 discriminator + 5 entity ID + 1 count + 9 one-byte keys + 3*8 longs +
// 12 reload + 2*4 floats + 2 booleans + 5 signed VarInt.
const MAX_BYTES = 67

function readValue (r, type) {
  switch (type) {
    case 'long': return r.take(8).readBigInt64BE()
    case 'int': return r.count(0xffffffff) | 0
    case 'float': return r.take(4).readFloatBE()
    case 'boolean': return r.bool()
    case 'reload_state': {
      const ordinal = r.take(4).readInt32BE()
      if (ordinal < 0 || ordinal > 4) throw new Error('Unknown PW2 TaCZ reload state')
      return Object.freeze({ ordinal, countdown: r.take(8).readBigInt64BE() })
    }
    default: throw new Error('Unsupported PW2 TaCZ entity data type')
  }
}

// Offline one-session inspector. ID meanings come solely from the matching
// stock LOGIN frame. No default mapping, client/world mutation, sends or timers.
function createPw2TaCzDataInspector (mappingPacket) {
  return createPw2TaCzMappedInspector(decodePw2TaCzEntityMapping(mappingPacket))
}

function createPw2TaCzMappedInspector (mapping) {
  if (mapping?.entityClass !== 'minecraft:living_entity' || mapping.size !== 9 || typeof mapping.lookup !== 'function') {
    throw new Error('Missing or invalid PW2 TaCZ LOGIN mapping')
  }
  return (channel, packet) => {
    if (channel !== CHANNEL || !Buffer.isBuffer(packet) || packet.length < 3 || packet.length > MAX_BYTES) {
      throw new Error('Invalid PW2 TaCZ entity data frame')
    }
    const r = new Reader(packet)
    if (r.byte() !== ID) throw new Error('Unsupported PW2 TaCZ entity data message')
    const entityId = r.count(0xffffffff) | 0
    const count = r.count(mapping.size)
    let seen = 0
    const entries = []
    for (let i = 0; i < count; i++) {
      const id = r.count(mapping.size - 1)
      if ((seen & (1 << id)) !== 0) throw new Error('Duplicate PW2 TaCZ entity data key')
      seen |= 1 << id
      const { key, type } = mapping.lookup(id)
      entries.push(Object.freeze({ key, value: readValue(r, type) }))
    }
    r.finish()
    return Object.freeze({ entityId, entries: Object.freeze(entries) })
  }
}

module.exports = { CHANNEL, VERSION, ID, MAX_BYTES, createPw2TaCzDataInspector, createPw2TaCzMappedInspector }
