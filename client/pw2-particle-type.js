'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, integer } = require('./codecs')
const { createPackParticles } = require('./addons/pack-particles')

const PW2_PARTICLE_TYPE_REGISTRY = 'minecraft:particle_type'
const PW2_PARTICLE_TYPE_COUNT = 731
const PW2_PARTICLE_TYPE_AUTHORITY_MAX = 64 * 1024
const PW2_PARTICLE_TYPE_SAMPLES_MAX = 4096
const PW2_PARTICLE_TYPE_BODY_MAX = 128
const MAX_ID = 0x7fffffff
const HEADER = Object.freeze({ longDistance: true, x: 1.25, y: 2.5, z: -3.75,
  offsetX: 0.125, offsetY: -0.25, offsetZ: 0.5, maxSpeed: 0.875, count: 3 })
const SPECIMENS = Object.freeze({
  'particle-type-flame.bin': Object.freeze({ name: 'minecraft:flame', data: null, fields: [] }),
  'particle-type-dust.bin': Object.freeze({ name: 'minecraft:dust',
    data: Object.freeze({ red: 0.25, green: 0.5, blue: 0.75, scale: 2 }), fields: ['red', 'green', 'blue', 'scale'] }),
  'particle-type-air-flow.bin': Object.freeze({ name: 'create:air_flow',
    data: Object.freeze({ x: -1, y: 64, z: 1025 }), fields: ['x', 'y', 'z'] })
})
const PW2_PARTICLE_TYPE_SAMPLE_FILES = Object.freeze(Object.keys(SPECIMENS))
const WITNESSES = new WeakSet()

function invalid (label) { throw new Error('Invalid PW2 particle type ' + label) }
function decimal (text, max, what) {
  if (!/^(?:0|[1-9][0-9]{0,9})$/.test(text) || Number(text) > max) invalid(what)
  return Number(text)
}
function rows (body, max, what) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > max) invalid(what + ' size')
  const lines = body.toString('latin1').split('\n')
  if (lines.pop() !== '') invalid(what + ' final newline')
  return lines
}

function project (snapshot, authority) {
  const lines = rows(authority, PW2_PARTICLE_TYPE_AUTHORITY_MAX, 'authority')
  if (lines.length !== PW2_PARTICLE_TYPE_COUNT ||
      !(snapshot?.entries instanceof Map) || snapshot.entries.size !== PW2_PARTICLE_TYPE_COUNT ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) invalid('full stock census without remaps required')
  const byName = new Map()
  const byId = new Map()
  let lastId = -1
  for (const line of lines) {
    const row = line.split('\t')
    if (row.length !== 2) invalid('authority row')
    const [idText, name] = row
    const id = decimal(idText, MAX_ID, 'authority ID')
    if (name.length > 256 || /\s/.test(name) || !RESOURCE.test(name) ||
        id <= lastId || byName.has(name)) invalid('authority name, duplicate or ordering')
    if (snapshot.entries.get(name) !== id) invalid('authority disagrees with Forge snapshot: ' + name)
    const type = Object.freeze({ id, name })
    byName.set(name, type)
    byId.set(id, type)
    lastId = id
  }
  return {
    registry: PW2_PARTICLE_TYPE_REGISTRY,
    count: byName.size,
    getByName: name => byName.get(name),
    getById: id => byId.get(id)
  }
}

function encodeSpecimen (id, expected) {
  const bytes = Buffer.alloc(45 + expected.fields.length * 4)
  bytes[0] = 1
  let offset = 1
  for (const value of [HEADER.x, HEADER.y, HEADER.z]) {
    bytes.writeDoubleBE(value, offset)
    offset += 8
  }
  for (const value of [HEADER.offsetX, HEADER.offsetY, HEADER.offsetZ, HEADER.maxSpeed]) {
    bytes.writeFloatBE(value, offset)
    offset += 4
  }
  offset = bytes.writeInt32BE(HEADER.count, offset)
  for (const field of expected.fields) {
    offset = expected.name === 'minecraft:dust'
      ? bytes.writeFloatBE(expected.data[field], offset)
      : bytes.writeInt32BE(expected.data[field], offset)
  }
  return Buffer.concat([integer(id), bytes])
}

function makePw2ParticleTypeWitness (snapshot, authority, manifest, bodies) {
  const view = project(snapshot, authority)
  const sampleLines = rows(manifest, PW2_PARTICLE_TYPE_SAMPLES_MAX, 'samples')
  if (sampleLines.shift() !== 'file\tname\tid\toptionBytes\tbodyBytes' ||
      sampleLines.length !== PW2_PARTICLE_TYPE_SAMPLE_FILES.length ||
      !bodies || Object.getPrototypeOf(bodies) !== Object.prototype ||
      Object.keys(bodies).length !== PW2_PARTICLE_TYPE_SAMPLE_FILES.length ||
      !PW2_PARTICLE_TYPE_SAMPLE_FILES.every(file => Object.hasOwn(bodies, file))) {
    invalid('complete detached specimen set required')
  }

  // Reuse the older parser for the intersection explicitly verified by the
  // same stock PW2 boot. Never send the entire 731-entry registry into it and
  // never guess an empty option body from an unknown registered particle ID.
  const supported = new Map(Object.values(SPECIMENS).map(({ name }) => {
    const type = view.getByName(name)
    if (!type) invalid('missing native specimen type: ' + name)
    return [name, type.id]
  }))
  const legacy = createPackParticles({ entries: supported, aliases: new Map(),
    overrides: new Map(), blocked: [] }, { requireExact: false })

  const verified = new Map()
  for (const line of sampleLines) {
    const cols = line.split('\t')
    const [file, name, idText, optionText, bodyText] = cols
    const expected = Object.hasOwn(SPECIMENS, file) && SPECIMENS[file]
    if (cols.length !== 5 || !expected || verified.has(file) || expected.name !== name) invalid('samples specimen identity')
    const type = view.getByName(name)
    const id = decimal(idText, MAX_ID, 'samples type ID')
    const optionLength = decimal(optionText, PW2_PARTICLE_TYPE_BODY_MAX, 'samples option size')
    const byteLength = decimal(bodyText, PW2_PARTICLE_TYPE_BODY_MAX, 'samples body size')
    const body = bodies[file]
    if (!Buffer.isBuffer(body) || !body.length || body.length !== byteLength ||
        view.getById(id) !== type || optionLength !== expected.fields.length * 4) invalid('specimen body or native ID')
    const reader = new Reader(body)
    const wireId = reader.count(MAX_ID)
    if (legacy.lookup(wireId) !== name || wireId !== id) invalid('packet specimen registry ID')
    const decoded = legacy.decodeWorldParticle(body)
    if (decoded.name !== name || decoded.id !== id ||
        Object.keys(HEADER).some(k => !Object.is(decoded[k], HEADER[k])) ||
        (expected.data === null ? decoded.data !== null :
          !decoded.data || Object.keys(decoded.data).length !== expected.fields.length ||
          expected.fields.some(k => !Object.is(decoded.data[k], expected.data[k]))) ||
        !encodeSpecimen(id, expected).equals(body)) invalid('packet specimen field semantics or canonical body')
    verified.set(file, Object.freeze({ file, type, ...HEADER, options: expected.data, optionLength, byteLength,
      sha256: createHash('sha256').update(body).digest('hex') }))
  }
  const result = Object.freeze({ ...view, behaviorApplied: false,
    observations: Object.freeze(PW2_PARTICLE_TYPE_SAMPLE_FILES.map(file => verified.get(file))) })
  WITNESSES.add(result)
  return result
}

const isPw2ParticleTypeWitness = value => WITNESSES.has(value)

module.exports = {
  PW2_PARTICLE_TYPE_REGISTRY,
  PW2_PARTICLE_TYPE_COUNT,
  PW2_PARTICLE_TYPE_SAMPLE_FILES,
  PW2_PARTICLE_TYPE_AUTHORITY_MAX,
  PW2_PARTICLE_TYPE_SAMPLES_MAX,
  PW2_PARTICLE_TYPE_BODY_MAX,
  makePw2ParticleTypeWitness,
  isPw2ParticleTypeWitness
}
