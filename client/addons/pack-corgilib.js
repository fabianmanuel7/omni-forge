'use strict'

const { Reader } = require('../codecs')

const MOD_ID = 'corgilib'
const MOD_VERSION = '4.0.3.5'
const CHANNEL = 'corgilib:network'
const VERSION = '1'
const STRUCTURE_TRACKER = 1
const MAX_JSON_BYTES = 160
// FriendlyByteBuf encodes this RecordCodecBuilder as a length-prefixed
// JsonOps object with precisely two boolean fields. Accept either order.
const TRACKER_JSON = /^[ \r\n\t]*\{[ \r\n\t]*"(insideStructure|insideStructurePiece)"[ \r\n\t]*:[ \r\n\t]*(true|false)[ \r\n\t]*,[ \r\n\t]*"(insideStructure|insideStructurePiece)"[ \r\n\t]*:[ \r\n\t]*(true|false)[ \r\n\t]*\}[ \r\n\t]*$/

function decodeCorgilibStructure (packet) {
  const r = new Reader(packet)
  const discriminator = r.byte()
  if (discriminator !== STRUCTURE_TRACKER) {
    throw new Error(discriminator === 0 ? 'CorgiLib structure edit is serverbound' : 'Unknown CorgiLib discriminator ' + discriminator)
  }
  const entityId = r.count(0x7fffffff)
  const fields = TRACKER_JSON.exec(r.string(MAX_JSON_BYTES))
  if (!fields || fields[1] === fields[3]) throw new Error('Invalid CorgiLib structure tracker fields')
  r.finish()
  const flags = { [fields[1]]: fields[2] === 'true', [fields[3]]: fields[4] === 'true' }
  return { entityId, insideStructure: flags.insideStructure, insideStructurePiece: flags.insideStructurePiece }
}

function createCorgilibAdapter () {
  let last = null
  let observed = 0
  const handler = Object.freeze({
    version: VERSION,
    play (payload, _client, report = () => {}) {
      last = Object.freeze(decodeCorgilibStructure(payload))
      observed++
      report('corgilib_structure_tracker_update', { ...last, observed })
    }
  })
  return { handler, state: () => ({ last, observed }) }
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, decodeCorgilibStructure, createCorgilibAdapter }
