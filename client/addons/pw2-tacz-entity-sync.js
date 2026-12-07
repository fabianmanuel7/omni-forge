'use strict'

const { Reader } = require('../codecs')

// The exact TaCZ build in the stock Prehistoric World 2 9.3.0 server.
const CHANNEL = 'tacz:handshake'
const VERSION = '1.0.14'
const ENTITY_CLASS = 'minecraft:living_entity'
const CLASS_BYTES = Buffer.from(ENTITY_CLASS)
const KEYS = [
  ['tacz:shoot_cool_down', 'long'],
  ['tacz:melee_cool_down', 'long'],
  ['tacz:reload_state', 'reload_state'],
  ['tacz:aiming_progress', 'float'],
  ['tacz:draw_cool_down', 'long'],
  ['tacz:is_aiming', 'boolean'],
  ['tacz:sprint_time', 'float'],
  ['tacz:is_bolting', 'boolean'],
  ['tacz:throwable_using', 'int']
].map(([key, type]) => ({ name: Buffer.from(key), descriptor: Object.freeze({ key, type }) }))
const MAPPING_ID = 2
const ACK_ID = 1
const MAPPING_BYTES = 400

// Strict projection of the original writer. The local keys define the schema;
// the server assigns IDs. Preserve that assignment, never assume wire order.
function decodePw2TaCzEntityMapping (packet) {
  if (!Buffer.isBuffer(packet) || packet.length !== MAPPING_BYTES) throw new Error('Invalid PW2 TaCZ mapping length')
  const r = new Reader(packet)
  if (r.byte() !== MAPPING_ID) throw new Error('Unsupported PW2 TaCZ mapping message')
  if (r.take(4).readInt32BE() !== KEYS.length) throw new Error('Unexpected PW2 TaCZ mapping count')

  const keyByWireId = new Uint8Array(KEYS.length)
  let seenKeys = 0
  for (let i = 0; i < KEYS.length; i++) {
    if (!r.bytes(64).equals(CLASS_BYTES)) throw new Error('Unknown PW2 TaCZ entity class')
    const name = r.bytes(64)
    const index = KEYS.findIndex(key => name.equals(key.name))
    if (index < 0) throw new Error('Unknown PW2 TaCZ data key')
    const id = r.count(KEYS.length - 1)
    if (keyByWireId[id] || (seenKeys & (1 << index))) throw new Error('Duplicate PW2 TaCZ mapping key or ID')
    seenKeys |= 1 << index
    keyByWireId[id] = index + 1
  }
  r.finish()

  // The typed array is private, contains no network bytes, and is published
  // only once all rows are validated.
  return Object.freeze({
    entityClass: ENTITY_CLASS,
    size: keyByWireId.length,
    lookup (id) {
      if (!Number.isInteger(id) || id < 0 || id >= keyByWireId.length) return undefined
      return KEYS[keyByWireId[id] - 1]?.descriptor
    }
  })
}

// Candidate early-login adapter, deliberately not installed in any profile.
function createPw2TaCzEntityMappingSession () {
  let mapping
  const handler = Object.freeze({
    version: VERSION,
    maxBytes: MAPPING_BYTES,
    reply: 'wrapped',
    maxReplyBytes: 1,
    decode (packet) {
      if (mapping) throw new Error('PW2 TaCZ mapping already installed in this session')
      const next = decodePw2TaCzEntityMapping(packet)
      const reply = Buffer.from([ACK_ID])
      mapping = next
      return reply
    }
  })
  return Object.freeze({ handler, getMapping: () => mapping })
}

module.exports = { CHANNEL, VERSION, MAPPING_BYTES, decodePw2TaCzEntityMapping, createPw2TaCzEntityMappingSession }
