'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, integer } = require('./codecs')

const PW2_MOB_EFFECT_REGISTRY = 'minecraft:mob_effect'
const PW2_MOB_EFFECT_COUNT = 149
const PW2_MOB_EFFECT_MAX_AUTHORITY = 32 * 1024
const PW2_MOB_EFFECT_MAX_MANIFEST = 2048
const PW2_MOB_EFFECT_MAX_BODY = 64
const MAX_ID = 0x7fffffff
const MAX_NAME = 256
const specimenKinds = Object.freeze([
  Object.freeze({ specimen: 'speed', name: 'minecraft:speed', token: 101, amplifier: 0, duration: 85, flags: 6 }),
  Object.freeze({ specimen: 'sugar-rush', name: 'alexscaves:sugar_rush', token: 310, amplifier: 2, duration: 300, flags: 5 }),
  Object.freeze({ specimen: 'buffeted', name: 'yungscavebiomes:buffeted', token: 24, amplifier: 7, duration: 640, flags: 0 })
])
const PW2_MOB_EFFECT_SPECIMENS = Object.freeze(specimenKinds.map(specimen => specimen.specimen))
const PW2_MOB_EFFECT_MAX_BODIES = PW2_MOB_EFFECT_SPECIMENS.length * PW2_MOB_EFFECT_MAX_BODY

function invalid (detail) {
  throw new Error('Invalid PW2 mob effect proof: ' + detail)
}

function table (buffer, max, header, count, label) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > max) invalid(label + ' size')
  const rows = buffer.toString('latin1').split('\n')
  if (rows.shift() !== header || rows.pop() !== '' || rows.length !== count) invalid(label + ' table')
  return rows.map(row => row.split('\t'))
}

function natural (raw, max, label) {
  if (!/^(?:0|[1-9][0-9]{0,9})(?![\s\S])/.test(raw) || Number(raw) > max) invalid(label)
  return Number(raw)
}

function sampleShape (body, desired, effect) {
  const reader = new Reader(body)
  const token = reader.count(MAX_ID)
  const effectId = reader.count(MAX_ID)
  const amplifier = reader.byte()
  const duration = reader.count(MAX_ID)
  const flags = reader.byte()
  // The exact detached originals have no optional FactorData. Never
  // normalize an unknown marker, consume NBT, or dispatch an effect.
  if (reader.byte() !== 0) invalid('unsupported factor data')
  reader.finish()
  if (token !== desired.token || effectId !== effect.id || amplifier !== desired.amplifier ||
      duration !== desired.duration || flags !== desired.flags) invalid('native packet fields disagree: ' + desired.specimen)
  const canonical = Buffer.concat([integer(token), integer(effectId), Buffer.of(amplifier), integer(duration), Buffer.of(flags, 0)])
  if (!body.equals(canonical)) invalid('noncanonical native body: ' + desired.specimen)
  return Object.freeze({ token, effect, amplifier, duration, flags,
    ambient: (flags & 1) !== 0, particles: (flags & 2) !== 0, icon: (flags & 4) !== 0, factor: null })
}

// Native capture proves all Forge/BuiltIn IDs and exactly three separately
// written/read/re-written packets. This projects immutable evidence only, not
// general MobEffectInstance support or a PLAY handler.
function makePw2MobEffectInstaller (authority, manifest, bodies) {
  const byName = new Map()
  const byId = new Map()
  let previous = ''
  for (const row of table(authority, PW2_MOB_EFFECT_MAX_AUTHORITY, 'name\tid', PW2_MOB_EFFECT_COUNT, 'native authority')) {
    const [name, rawId] = row
    if (row.length !== 2 || name.length > MAX_NAME || /\s/.test(name) || !RESOURCE.test(name) || name <= previous) {
      invalid('duplicate, invalid or unordered native authority name')
    }
    const id = natural(rawId, MAX_ID, 'native authority ID')
    if (byId.has(id)) invalid('duplicate native authority ID')
    const effect = Object.freeze({ name, id })
    byName.set(name, effect)
    byId.set(id, effect)
    previous = name
  }
  if (!Buffer.isBuffer(bodies) || !bodies.length || bodies.length > PW2_MOB_EFFECT_MAX_BODIES) invalid('aggregate size')
  const samples = table(manifest, PW2_MOB_EFFECT_MAX_MANIFEST,
    'specimen\tname\tid\ttoken\tamplifier\tduration\tflags\toffset\tbytes\tsha256',
    specimenKinds.length, 'native writer')
  let consumed = 0
  const observations = Object.freeze(samples.map((row, index) => {
    const desired = specimenKinds[index]
    const [specimen, name, rawId, token, amplifier, duration, flags, offset, length, sha256] = row
    const effect = byName.get(name)
    if (row.length !== 10 || specimen !== desired.specimen || name !== desired.name || !effect ||
        natural(rawId, MAX_ID, 'native writer ID') !== effect.id ||
        token !== String(desired.token) || amplifier !== String(desired.amplifier) ||
        duration !== String(desired.duration) || flags !== String(desired.flags)) invalid('native writer metadata: ' + desired.specimen)
    const byteOffset = natural(offset, PW2_MOB_EFFECT_MAX_BODIES, 'native body offset')
    const byteLength = natural(length, PW2_MOB_EFFECT_MAX_BODY, 'native body length')
    if (byteOffset !== consumed || !byteLength || byteOffset + byteLength > bodies.length ||
        !/^[0-9a-f]{64}$/.test(sha256)) invalid('native body position, size or digest')
    const body = bodies.subarray(byteOffset, byteOffset + byteLength)
    if (createHash('sha256').update(body).digest('hex') !== sha256) invalid('native body digest')
    consumed += byteLength
    return Object.freeze({ specimen, ...sampleShape(body, desired, effect), byteOffset, byteLength, sha256 })
  }))
  if (consumed !== bodies.length) invalid('unexpected trailing native bodies')

  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== PW2_MOB_EFFECT_COUNT ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) invalid('expected full snapshot without remaps')
    for (const [name, effect] of byName) {
      if (snapshot.entries.get(name) !== effect.id) invalid('snapshot differs from original authority: ' + name)
    }
    return Object.freeze({
      registry: PW2_MOB_EFFECT_REGISTRY,
      count: byName.size,
      observations,
      getByName: name => byName.get(name),
      getById: id => byId.get(id)
    })
  }
}

module.exports = {
  PW2_MOB_EFFECT_REGISTRY,
  PW2_MOB_EFFECT_COUNT,
  PW2_MOB_EFFECT_MAX_AUTHORITY,
  PW2_MOB_EFFECT_MAX_MANIFEST,
  PW2_MOB_EFFECT_MAX_BODY,
  PW2_MOB_EFFECT_MAX_BODIES,
  PW2_MOB_EFFECT_SPECIMENS,
  makePw2MobEffectInstaller
}
