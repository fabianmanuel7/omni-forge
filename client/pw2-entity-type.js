'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, integer } = require('./codecs')

const PW2_ENTITY_TYPE_REGISTRY = 'minecraft:entity_type'
const PW2_ENTITY_TYPE_COUNT = 1216
const PW2_ENTITY_TYPE_MAX_AUTHORITY = 96 * 1024
const PW2_ENTITY_TYPE_MAX_MANIFEST = 2048
const PW2_ENTITY_TYPE_MAX_BODY = 128
const MAX_ID = 0x7fffffff
const MAX_NAME = 256
const specimens = Object.freeze([
  Object.freeze({
    specimen: 'bee', name: 'minecraft:bee', token: 27, uuid: '00000000-0000-4000-8000-000000000001',
    position: Object.freeze(['1.25', '64.0', '-3.5']), angles: Object.freeze([32, -64, 0]),
    data: 0, motion: Object.freeze([1000, 0, -2000])
  }),
  Object.freeze({
    specimen: 'grottoceratops', name: 'alexscaves:grottoceratops', token: 310, uuid: '00000000-0000-4000-8000-000000000002',
    position: Object.freeze(['-8.75', '72.5', '10.25']), angles: Object.freeze([-32, 96, -128]),
    data: 0, motion: Object.freeze([4000, -1000, 2000])
  })
])
const PW2_ENTITY_TYPE_SPECIMENS = Object.freeze(specimens.map(x => x.specimen))
const PW2_ENTITY_TYPE_MAX_BODIES = PW2_ENTITY_TYPE_SPECIMENS.length * PW2_ENTITY_TYPE_MAX_BODY

function invalid (detail) { throw new Error('Invalid PW2 entity type proof: ' + detail) }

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

function scalars (reader, width, read) {
  return Array.from({ length: 3 }, () => reader.take(width)[read](0))
}

function encodeScalars (values, width, write) {
  const buffer = Buffer.alloc(3 * width)
  values.forEach((value, index) => buffer[write](value, index * width))
  return buffer
}

function exactValues (actual, expected) {
  return actual.every((value, i) => Object.is(value, expected[i]))
}

// The original AddEntity writer uses signed quantized angles and velocities.
// Interpret only the exact two detached vanilla envelopes, not a Forge spawn
// wrapper, extra spawn data, metadata, constructor, or gameplay.
function sampleShape (body, desired, type) {
  const reader = new Reader(body)
  const token = reader.count(MAX_ID)
  const uuidBytes = reader.take(16)
  if (!uuidBytes.equals(Buffer.from(desired.uuid.replaceAll('-', ''), 'hex'))) invalid('native UUID disagrees')
  const typeId = reader.count(MAX_ID)
  const position = scalars(reader, 8, 'readDoubleBE')
  const angles = scalars(reader, 1, 'readInt8')
  const data = reader.count(MAX_ID)
  const motion = scalars(reader, 2, 'readInt16BE')
  reader.finish()
  if (token !== desired.token || typeId !== type.id || data !== desired.data ||
      position.some(value => !Number.isFinite(value)) || !exactValues(position, desired.position.map(Number)) ||
      !exactValues(angles, desired.angles) || motion.some(value => Math.abs(value) > 31200) ||
      !exactValues(motion, desired.motion)) invalid('native AddEntity fields disagree: ' + desired.specimen)
  const canonical = Buffer.concat([
    integer(token), uuidBytes, integer(typeId), encodeScalars(position, 8, 'writeDoubleBE'),
    encodeScalars(angles, 1, 'writeInt8'), integer(data), encodeScalars(motion, 2, 'writeInt16BE')
  ])
  if (!body.equals(canonical)) invalid('noncanonical native AddEntity body')
  return Object.freeze({
    token, uuid: desired.uuid, type, position: Object.freeze(position), angles: Object.freeze(angles),
    data, motion: Object.freeze(motion)
  })
}

function makePw2EntityTypeInstaller (authority, manifest, bodies) {
  const byName = new Map()
  const byId = new Map()
  let previous = ''
  for (const row of table(authority, PW2_ENTITY_TYPE_MAX_AUTHORITY, 'name\tid', PW2_ENTITY_TYPE_COUNT, 'native authority')) {
    const [name, rawId] = row
    if (row.length !== 2 || name.length > MAX_NAME || /\s/.test(name) || !RESOURCE.test(name) || name <= previous) {
      invalid('duplicate, invalid or unordered native authority name')
    }
    const id = natural(rawId, MAX_ID, 'native authority ID')
    if (byId.has(id)) invalid('duplicate native authority ID')
    const type = Object.freeze({ name, id })
    byName.set(name, type)
    byId.set(id, type)
    previous = name
  }
  if (!Buffer.isBuffer(bodies) || !bodies.length || bodies.length > PW2_ENTITY_TYPE_MAX_BODIES) invalid('aggregate size')
  const samples = table(manifest, PW2_ENTITY_TYPE_MAX_MANIFEST,
    'specimen\tname\tid\ttoken\tuuid\tx\ty\tz\tpitch\tyaw\theadYaw\tdata\tmotionX\tmotionY\tmotionZ\toffset\tbytes\tsha256',
    specimens.length, 'native writer')
  let consumed = 0
  const observations = Object.freeze(samples.map((row, index) => {
    const desired = specimens[index]
    const [specimen, name, rawId, token, uuid, x, y, z, pitch, yaw, headYaw, data, dx, dy, dz, offset, length, sha256] = row
    const type = byName.get(name)
    const fields = [pitch, yaw, headYaw, data, dx, dy, dz]
    if (row.length !== 18 || specimen !== desired.specimen || name !== desired.name || !type ||
        natural(rawId, MAX_ID, 'native writer ID') !== type.id || token !== String(desired.token) || uuid !== desired.uuid ||
        !exactValues([x, y, z], desired.position) ||
        !exactValues(fields, [...desired.angles, desired.data, ...desired.motion].map(String))) invalid('native writer metadata: ' + desired.specimen)
    const byteOffset = natural(offset, PW2_ENTITY_TYPE_MAX_BODIES, 'native body offset')
    const byteLength = natural(length, PW2_ENTITY_TYPE_MAX_BODY, 'native body length')
    if (byteOffset !== consumed || !byteLength || byteOffset + byteLength > bodies.length ||
        !/^[0-9a-f]{64}$/.test(sha256)) invalid('native body position, size or digest')
    const body = bodies.subarray(byteOffset, byteOffset + byteLength)
    if (createHash('sha256').update(body).digest('hex') !== sha256) invalid('native body digest')
    consumed += byteLength
    return Object.freeze({ specimen, ...sampleShape(body, desired, type), byteOffset, byteLength, sha256 })
  }))
  if (consumed !== bodies.length) invalid('unexpected trailing native bodies')

  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== PW2_ENTITY_TYPE_COUNT ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) invalid('expected full snapshot without remaps')
    for (const [name, type] of byName) {
      if (snapshot.entries.get(name) !== type.id) invalid('snapshot differs from original authority: ' + name)
    }
    return Object.freeze({
      registry: PW2_ENTITY_TYPE_REGISTRY,
      count: byName.size,
      observations,
      getByName: name => byName.get(name),
      getById: id => byId.get(id)
    })
  }
}

module.exports = {
  PW2_ENTITY_TYPE_REGISTRY,
  PW2_ENTITY_TYPE_COUNT,
  PW2_ENTITY_TYPE_MAX_AUTHORITY,
  PW2_ENTITY_TYPE_MAX_MANIFEST,
  PW2_ENTITY_TYPE_MAX_BODY,
  PW2_ENTITY_TYPE_MAX_BODIES,
  PW2_ENTITY_TYPE_SPECIMENS,
  makePw2EntityTypeInstaller
}
