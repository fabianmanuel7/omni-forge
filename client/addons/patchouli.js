'use strict'

const { Reader, RESOURCE } = require('../codecs')

const MOD_ID = 'patchouli'
const MOD_VERSION = '1.20.1-85-FORGE'
const MOD_SHA256 = '05f7b5d52f6b8f0fd7f8b4822fa07a192d1394d83a264309c9d221d6d4fd21c5'
const CHANNEL = 'patchouli:main'
const CHANNEL_VERSION = '1'
const MAX_UTF = 32767

function resource (wire) {
  const name = wire.includes(':') ? wire : 'minecraft:' + wire
  if (!RESOURCE.test(name)) throw new Error('Invalid Patchouli resource location')
  return name
}

// Java FriendlyByteBuf readVarInt returns a signed 32-bit value. A negative
// page is observable in the protocol and is not an unsigned page index.
function signedVarInt (r) {
  let value = 0
  for (let i = 0; i < 5; i++) {
    const b = r.byte()
    if (i === 4 && (b & 0xf0)) throw new Error('Invalid Patchouli page VarInt')
    value |= (b & 0x7f) << (7 * i)
    if (!(b & 0x80)) {
      if (i && b === 0) throw new Error('Noncanonical Patchouli page VarInt')
      return value
    }
  }
  throw new Error('Oversized Patchouli page VarInt')
}

function readString (r) {
  const s = r.string(MAX_UTF * 3)
  if (s.length > MAX_UTF) throw new Error('Patchouli resource exceeds Java UTF-16 limit')
  return s
}

function decodePatchouliClientbound (packet) {
  const r = new Reader(packet)
  const id = r.count(255)
  if (id === 0) {
    const book = resource(readString(r))
    const rawEntry = readString(r)
    const entry = rawEntry ? resource(rawEntry) : null
    const page = signedVarInt(r)
    r.finish()
    return Object.freeze({ kind: 'open', book, entry, page })
  }
  if (id === 1) {
    r.finish()
    return Object.freeze({ kind: 'reload' })
  }
  throw new Error('Unimplemented Patchouli clientbound packet ' + id)
}

function createPatchouliAdapter ({ onReload = () => {} } = {}) {
  let generation = 0
  let opens = 0
  let view = null
  return Object.freeze({
    handler: Object.freeze({
      version: CHANNEL_VERSION,
      play (packet, _client, report = () => {}) {
        const event = decodePatchouliClientbound(packet)
        if (event.kind === 'reload') {
          generation++
          if (view) view = Object.freeze({ ...view, stale: true })
          onReload(generation)
          report('patchouli_reloaded', { generation })
        } else {
          view = Object.freeze({ book: event.book, entry: event.entry, page: event.page, generation, stale: false })
          opens++
          report('patchouli_book_opened', { ...view, opens })
        }
      }
    }),
    state: () => Object.freeze({ generation, opens, view })
  })
}

module.exports = { MOD_ID, MOD_VERSION, MOD_SHA256, CHANNEL, CHANNEL_VERSION,
  createPatchouliAdapter, decodePatchouliClientbound }
