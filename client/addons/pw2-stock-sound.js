'use strict'

const { Reader, RESOURCE } = require('../codecs')

const SOUND_EVENT = 'minecraft:sound_event'
const SOUND_EVENT_ROWS = 5004
const MAX_SOUND_ID = 0x7ffffffe // the holder adds one before writing a signed Java VarInt
const MAX_INLINE_NAME_BYTES = 512
const MAX_SOUND_BYTES = 576
const SOURCES = Object.freeze(['master', 'music', 'record', 'weather', 'block', 'hostile', 'neutral', 'player', 'ambient', 'voice'])
const registryViews = new WeakSet()

function soundName (s, max) {
  if (typeof s !== 'string' || s.length > max || !RESOURCE.test(s) || /\s/.test(s)) {
    throw new Error('Invalid PW2 sound resource')
  }
  return s
}

// Only derived from this attempt's Forge snapshot. No vanilla IDs or pack
// constants are used as a name lookup. A bounded dense window avoids an
// allocation based on the largest ID; uncommon sparse IDs remain supported.
function projectPw2SoundEvents (snapshot) {
  if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== SOUND_EVENT_ROWS ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('Unsupported PW2 sound registry layout or remapping')
  }
  const byName = new Map()
  const dense = new Array(SOUND_EVENT_ROWS * 2)
  let sparse
  const lookupName = id => id < dense.length ? dense[id] : sparse?.get(id)
  for (const [name, id] of snapshot.entries) {
    soundName(name, 256)
    if (!Number.isSafeInteger(id) || id < 0 || id > MAX_SOUND_ID || lookupName(id) !== undefined) {
      throw new Error('Duplicate or invalid PW2 sound registry ID')
    }
    byName.set(name, id)
    if (id < dense.length) dense[id] = name
    else (sparse ??= new Map()).set(id, name)
  }
  const view = Object.freeze({
    registry: SOUND_EVENT,
    count: byName.size,
    getById (id) {
      if (!Number.isSafeInteger(id) || id < 0 || id > MAX_SOUND_ID) return undefined
      const name = lookupName(id)
      return name === undefined ? undefined : Object.freeze({ id, name })
    },
    getByName (name) {
      const id = byName.get(name)
      return id === undefined ? undefined : Object.freeze({ id, name })
    }
  })
  registryViews.add(view)
  return view
}

function finiteFloat (reader, name) {
  const value = reader.take(4).readFloatBE()
  if (!Number.isFinite(value)) throw new Error('Invalid PW2 sound ' + name)
  return value
}

// Original 1.20.1 packet bodies (without packet ID/length/compression).
// Both raw packet writers use FriendlyByteBuf.writeIdMapHolder: 0 is an
// inline value, and registry-backed sound IDs are written as (id + 1).
// Do not pass minecraft-protocol objects, where the two layouts differ.
function decodePw2StockSound (body, kind, soundEvents) {
  if (kind !== 'position' && kind !== 'entity') throw new Error('Unknown PW2 sound packet kind')
  if (!Buffer.isBuffer(body) || body.length > MAX_SOUND_BYTES) throw new Error('Oversized or invalid PW2 sound packet body')
  if (!registryViews.has(soundEvents)) throw new Error('Expected a same-boot PW2 sound registry projection')
  const reader = new Reader(body)
  const holder = reader.count(MAX_SOUND_ID + 1)
  let sound
  if (holder === 0) {
    // Decode ASCII exactly; do not permit UTF-8 replacement, BOM elision,
    // suffix newlines or trim to turn invalid bytes into canonical keys.
    const name = soundName(reader.bytes(MAX_INLINE_NAME_BYTES).toString('latin1'), MAX_INLINE_NAME_BYTES)
    const fixedRange = reader.bool() ? finiteFloat(reader, 'fixed range') : null
    sound = Object.freeze({ kind: 'inline', name, fixedRange })
  } else {
    const row = soundEvents.getById(holder - 1)
    if (!row) throw new Error('Unknown PW2 sound registry ID ' + (holder - 1))
    sound = Object.freeze({ kind: 'registered', ...row })
  }
  const source = SOURCES[reader.count(SOURCES.length - 1)]
  // Coordinates are signed fixed-point integers (one unit = 1/8 block).
  // An entity ID is written as a signed int using Java's VarInt encoding.
  const origin = kind === 'position'
    ? { x: reader.take(4).readInt32BE() / 8, y: reader.take(4).readInt32BE() / 8, z: reader.take(4).readInt32BE() / 8 }
    : { entityId: reader.count(0xffffffff) | 0 }
  const volume = finiteFloat(reader, 'volume')
  const pitch = finiteFloat(reader, 'pitch')
  const seed = reader.take(8).readBigInt64BE()
  reader.finish()
  return Object.freeze({ kind, sound, source, ...origin, volume, pitch, seed })
}

module.exports = { SOUND_EVENT, SOUND_EVENT_ROWS, projectPw2SoundEvents, decodePw2StockSound }
