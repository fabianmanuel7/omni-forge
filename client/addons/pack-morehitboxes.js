'use strict'

const { Reader } = require('../codecs')

const MOD_ID = 'morehitboxes'
const MOD_VERSION = '1.9.2'
const CHANNEL = 'morehitboxes:main'
const VERSION = '1'
const MAX_ENTITY_TYPES = 2048
const MAX_BOXES_PER_TYPE = 1024
const MAX_BOXES = 16384
const MAX_TEXT = 1024

function decodeHitboxSnapshot (data) {
  const r = new Reader(data)
  if (r.byte() !== 0) throw new Error('Unknown MoreHitboxes message')
  const count = r.count(MAX_ENTITY_TYPES)
  const definitions = new Map()
  let boxes = 0
  for (let i = 0; i < count; i++) {
    const entityType = r.resource()
    if (definitions.has(entityType)) throw new Error('Duplicate MoreHitboxes entity type')
    const records = r.count(MAX_BOXES_PER_TYPE)
    boxes += records
    if (boxes > MAX_BOXES) throw new Error('Too many MoreHitboxes geometry records')
    const hitboxes = Array.from({ length: records }, () => {
      const name = r.string(MAX_TEXT)
      const position = Object.freeze({
        x: r.take(8).readDoubleBE(), y: r.take(8).readDoubleBE(), z: r.take(8).readDoubleBE()
      })
      const width = r.take(4).readFloatBE()
      const height = r.take(4).readFloatBE()
      if (![position.x, position.y, position.z, width, height].every(Number.isFinite) || width < 0 || height < 0) {
        throw new Error('Invalid MoreHitboxes geometry')
      }
      return Object.freeze({ name, position, width, height, ref: r.string(MAX_TEXT),
        isAttackBox: r.bool(), isAnchor: r.bool() })
    })
    definitions.set(entityType, Object.freeze(hitboxes))
  }
  r.finish()
  return { definitions, boxes }
}

function createMoreHitboxesAdapter () {
  let definitions = new Map()
  let boxes = 0
  let updates = 0
  return {
    handler: Object.freeze({
      version: VERSION,
      play (data, _client, report = () => {}) {
        // The original client replaces the complete map, not a patch. Make
        // the new snapshot visible only after fully validating the payload.
        const next = decodeHitboxSnapshot(data)
        definitions = next.definitions
        boxes = next.boxes
        updates++
        report('morehitboxes_definitions_synced', { entityTypes: definitions.size, boxes, updates })
      }
    }),
    state: () => ({ definitions: new Map(definitions), boxes, updates })
  }
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, decodeHitboxSnapshot, createMoreHitboxesAdapter }
