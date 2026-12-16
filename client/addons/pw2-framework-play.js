'use strict'

const { createHash } = require('node:crypto')
const { Reader } = require('../codecs')
const { MAX_TRACKER_BYTES, readFrameworkTracker } = require('./pw2-framework-tracker')
const projections = require('./pw2-framework-projection')

const CHANNEL = 'framework:play'
const VERSION = '1'
const ENTITY_BYTES = 384
const CONFIG_BYTES = 26719
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const BP = 'com.mrcrayfish.backpacked.'
const FW = 'com.mrcrayfish.framework.api.sync.Serializers$'
const player = 'minecraft:player'
const key = (entityClass, name, mode, serializer, read) => ({ entityClass, name, mode, serializer, read })

function readCosmetic (r) {
  if (!r.bool()) return null
  const cosmetic = r.bool() ? UTF8.decode(r.bytes(256)) : null
  const showWithElytra = r.bool()
  const showEffects = r.bool()
  return Object.freeze({ cosmetic, showWithElytra, showEffects })
}

function readTrader (r) {
  return Object.freeze({ initialized: r.bool(), equippedBackpack: r.bool(), spawnedLoot: r.bool() })
}

// The Minecraft VarInt writer uses a 32-bit unsigned bit pattern even when
// the logical Java integer (e.g. the selected slot sentinel) is negative.
const signed = r => r.count(0xffffffff) | 0
const specs = [
  key(player, 'backpacked:selected_backpack', 'SELF_ONLY', FW + '4', signed),
  key(player, 'backpacked:backpack', 'NONE', FW + '13'),
  key(player, 'backpacked:backpacks', 'NONE', BP + 'common.CustomDataSerializers$3'),
  key(player, 'backpacked:cosmetic_backpack', 'ALL', BP + 'common.CustomDataSerializers$1', readCosmetic),
  key(player, 'backpacked:unlock_tracker', 'SELF_ONLY', BP + 'data.unlock.UnlockTracker$Serializer'),
  key(player, 'backpacked:unlockable_backpack_slots', 'NONE', BP + 'common.backpack.UnlockableSlots$1'),
  key('minecraft:wandering_trader', 'backpacked:trader_pickpocketing', 'TRACKING_ONLY', BP + 'data.pickpocket.TraderPickpocketing$Serializer', readTrader),
  key(player, 'backpacked:immortal_cooldown', 'SELF_ONLY', FW + '4', signed),
  key(player, 'backpacked:backpack_scale', 'ALL', FW + '4', signed),
  key('refurbished_furniture:seat', 'refurbished_furniture:lock_yaw', 'TRACKING_ONLY', FW + '1', r => r.bool())
].map(Object.freeze)
const byKey = new Map(specs.map(spec => [spec.name, spec]))
const syncConfigs = projections.map(([name, length, digest, settings]) => ({
  name, bytes: Buffer.from(name, 'ascii'), length, digest, settings
}))

// Accept only independently known local/trusted registry evidence, not a blob
// from the remote connection. A single 0.8.0 boot's numeric IDs are not a
// protocol guarantee. There is no default registry or advertisement.
function compileRegistry (registry) {
  if (typeof registry !== 'string' || !registry.length || registry.length > 2048) {
    throw new Error('Missing bounded PW2 Framework registry evidence')
  }
  const lines = registry.trimEnd().split('\n')
  if (lines.length !== specs.length) throw new Error('Unexpected PW2 Framework registry size')
  const entries = new Array(specs.length)
  const names = new Set()
  for (const line of lines) {
    const [idStr, entityClass, name, mode, serializer, extra] = line.split(' ')
    const id = Number(idStr)
    const spec = byKey.get(name)
    if (extra !== undefined || String(id) !== idStr || !Number.isInteger(id) || id < 0 || id >= specs.length ||
      entries[id] || !spec || names.has(name) || spec.entityClass !== entityClass ||
      spec.mode !== mode || spec.serializer !== serializer) throw new Error('Unknown PW2 Framework registry shape')
    names.add(name)
    entries[id] = spec
  }
  return entries
}

function decodeConfig (r) {
  if (r.buffer.length > CONFIG_BYTES) throw new Error('Oversized PW2 Framework config update')
  const rawName = r.bytes(64)
  const cfg = syncConfigs.find(row => row.bytes.equals(rawName))
  if (!cfg) throw new Error('Unregistered PW2 Framework config update')
  const body = r.bytes(cfg.length)
  r.finish()
  if (body.length !== cfg.length || createHash('sha256').update(body).digest('hex') !== cfg.digest) {
    throw new Error('Unrecognized PW2 Framework config contents')
  }
  return Object.freeze({ type: 'config', name: cfg.name, settings: cfg.settings })
}

function decodeEntity (r, keys, tracker) {
  const limit = ENTITY_BYTES + (tracker ? MAX_TRACKER_BYTES : 0)
  if (r.buffer.length > limit) throw new Error('Oversized PW2 Framework entity update')
  let trackerBytes = 0
  const entityId = r.count(0x7fffffff)
  const count = r.count(5)
  if (count === 0) throw new Error('Empty PW2 Framework entity update')
  let entityClass
  let seen = 0
  const entries = []
  for (let i = 0; i < count; i++) {
    const id = r.count(keys.length - 1)
    const spec = keys[id]
    const read = tracker && spec.name === 'backpacked:unlock_tracker' ? readFrameworkTracker : spec.read
    if (!read) throw new Error('Unsupported PW2 Framework entity key: ' + spec.name)
    if (entityClass !== undefined && entityClass !== spec.entityClass) {
      throw new Error('Inconsistent PW2 Framework entity class')
    }
    const bit = 1 << id
    if (seen & bit) throw new Error('Repeated PW2 Framework entity key')
    seen |= bit
    entityClass = spec.entityClass
    const start = r.pos
    entries.push(Object.freeze({ name: spec.name, value: read(r) }))
    if (read === readFrameworkTracker) trackerBytes = r.pos - start
  }
  if (r.buffer.length - trackerBytes > ENTITY_BYTES) throw new Error('Oversized PW2 Framework entity update')
  r.finish()
  return Object.freeze({ type: 'entity', entityId, entityClass, entries: Object.freeze(entries) })
}

function createPw2FrameworkPlayDecoder (trustedRegistry, { tracker = false } = {}) {
  if (typeof tracker !== 'boolean') throw new TypeError('Expected a boolean Framework tracker option')
  const keys = compileRegistry(trustedRegistry)
  return frame => {
    if (!Buffer.isBuffer(frame) || frame.length < 2 || frame.length > CONFIG_BYTES) {
      throw new Error('Unsupported PW2 Framework play frame size')
    }
    const r = new Reader(frame)
    switch (r.count(2)) {
      case 1: return decodeEntity(r, keys, tracker)
      case 2: return decodeConfig(r)
      default: throw new Error('Unknown PW2 Framework play message')
    }
  }
}

// Diagnostic decoder only: no reply and no persistent per-entity storage.
// A future integration must apply values only to the correct, currently
// tracked entity and run the original-equivalent config RELOAD hooks.
module.exports = { CHANNEL, VERSION, createPw2FrameworkPlayDecoder }
