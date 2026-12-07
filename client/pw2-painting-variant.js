'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, integer } = require('./codecs')

const PW2_PAINTING_VARIANT_REGISTRY = 'minecraft:painting_variant'
const PW2_PAINTING_VARIANT_COUNT = 160
const PW2_PAINTING_VARIANT_MAX_MANIFEST = 64 * 1024
const HEADER = 'name\tid\twidth\theight\taccessorId\tserializerId\toffset\tbytes\tsha256'
// The transformed stock PW2 runtime assigns Painting accessor 13, not
// untransformed vanilla's 8. Its actual holder serializer keeps ID 24.
const ACCESSOR = 13
const SERIALIZER = 24
const MAX_BODY = 7
const MAX_ID = 0x7fffffff
const MAX_DIMENSION = 64
const PW2_PAINTING_VARIANT_MAX_BODIES = PW2_PAINTING_VARIANT_COUNT * MAX_BODY

function bounded (value, bound, label) {
  if (!Buffer.isBuffer(value) || value.length < 1 || value.length > bound) {
    throw new Error('Missing or oversized PW2 painting ' + label)
  }
  return value
}

function number (value, min, max, label) {
  const result = Number(value)
  if (!/^(?:0|[1-9][0-9]{0,9})$/.test(value) || result < min || result > max) {
    throw new Error('Noncanonical or out-of-range PW2 painting ' + label)
  }
  return result
}

function readDataValue (body) {
  const r = new Reader(bounded(body, MAX_BODY, 'DataValue'))
  if (r.byte() !== ACCESSOR || r.count(MAX_ID) !== SERIALIZER) {
    throw new Error('Unsupported PW2 painting DataValue accessor or serializer')
  }
  const id = r.count(MAX_ID)
  r.finish()
  return id
}

function writeDataValue (id) {
  return Buffer.concat([Buffer.of(ACCESSOR), integer(SERIALIZER), integer(id)])
}

// Every name and its width/height are from the same live Forge/BuiltIn object.
// The detached writers and readers independently prove the numeric IDs, not
// painting effects or entity state. The wire never supplies the dimensions.
function makePw2PaintingVariantInstaller (manifest, bodies) {
  const lines = Buffer.prototype.toString.call(
    bounded(manifest, PW2_PAINTING_VARIANT_MAX_MANIFEST, 'manifest'), 'latin1').split('\n')
  if (lines.pop() !== '' || lines.shift() !== HEADER || lines.length !== PW2_PAINTING_VARIANT_COUNT) {
    throw new Error('Invalid PW2 painting manifest header or table size')
  }
  bounded(bodies, PW2_PAINTING_VARIANT_MAX_BODIES, 'bodies')
  const byName = new Map()
  const byId = new Map()
  let previous = ''
  let offset = 0
  for (const line of lines) {
    const columns = line.split('\t')
    const [name, rawId, rawWidth, rawHeight, rawAccessor, rawSerializer, rawOffset, rawLength, hash] = columns
    if (columns.length !== 9 || name.length > 256 || !RESOURCE.test(name) || name <= previous ||
        rawAccessor !== String(ACCESSOR) || rawSerializer !== String(SERIALIZER) || rawOffset !== String(offset) ||
        !/^[0-9a-f]{64}$/.test(hash)) {
      throw new Error('Invalid or out-of-order PW2 painting manifest row')
    }
    const id = number(rawId, 0, MAX_ID, 'registry ID')
    const width = number(rawWidth, 1, MAX_DIMENSION, 'width')
    const height = number(rawHeight, 1, MAX_DIMENSION, 'height')
    const length = number(rawLength, 3, MAX_BODY, 'body length')
    if (byId.has(id) || offset + length > bodies.length) throw new Error('Duplicate PW2 painting ID or truncated aggregate')
    const body = Buffer.prototype.subarray.call(bodies, offset, offset + length)
    if (createHash('sha256').update(body).digest('hex') !== hash ||
        readDataValue(body) !== id || !writeDataValue(id).equals(body)) {
      throw new Error('PW2 painting native DataValue differs from manifest')
    }
    const row = Object.freeze({ name, id, width, height })
    byName.set(name, row)
    byId.set(id, row)
    previous = name
    offset += length
  }
  if (offset !== bodies.length) throw new Error('Unexpected PW2 painting aggregate trailing bytes')
  const kebab = byName.get('minecraft:kebab')
  if (kebab?.width !== 16 || kebab?.height !== 16) throw new Error('Expected vanilla PW2 painting anchor dimensions')
  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== PW2_PAINTING_VARIANT_COUNT ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
      throw new Error('Unsupported PW2 painting registry layout or remapping')
    }
    for (const [name, id] of snapshot.entries) {
      if (!byName.has(name) || byName.get(name).id !== id) throw new Error('PW2 painting snapshot differs from native authority')
    }
    return Object.freeze({
      registry: PW2_PAINTING_VARIANT_REGISTRY,
      count: PW2_PAINTING_VARIANT_COUNT,
      getByName: name => byName.get(name),
      getById: id => byId.get(id),
      decodeDataValue (body) {
        const row = byId.get(readDataValue(body))
        if (!row) throw new Error('Unassigned PW2 painting variant ID')
        return row
      },
      encodeDataValue (row) {
        if (!row || byId.get(row.id) !== row) throw new Error('Expected a PW2 painting variant registry member')
        return writeDataValue(row.id)
      },
      behaviorApplied: false
    })
  }
}

module.exports = { PW2_PAINTING_VARIANT_REGISTRY, PW2_PAINTING_VARIANT_COUNT, PW2_PAINTING_VARIANT_MAX_MANIFEST,
  PW2_PAINTING_VARIANT_MAX_BODIES, makePw2PaintingVariantInstaller }
