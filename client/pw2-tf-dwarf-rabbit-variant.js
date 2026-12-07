'use strict'

const { createHash } = require('node:crypto')
const { Reader, integer, str } = require('./codecs')

const PW2_TF_DWARF_RABBIT_VARIANT_REGISTRY = 'twilightforest:dwarf_rabbit_variant'
const PW2_TF_DWARF_RABBIT_VARIANT_MAX_MANIFEST = 2048
const PW2_TF_DWARF_RABBIT_VARIANT_MAX_BODY = 128
const MAX_INT = 0x7fffffff
const STRING_SERIALIZER_ID = 4
const colors = Object.freeze(['brown', 'dutch', 'white'])
const PW2_TF_DWARF_RABBIT_VARIANT_FILES = Object.freeze(colors.map(color => 'tf-dwarf-rabbit-' + color + '.bin'))
const PW2_TF_DWARF_RABBIT_VARIANT_NAMES = Object.freeze(colors.map(color => 'twilightforest:' + color))
const header = 'name\tid\ttexture\taccessorId\tserializerId\tfile\tbytes\tsha256'

function fail (message) {
  throw new Error('Invalid PW2 Twilight dwarf rabbit proof: ' + message)
}

function number (raw, max, label) {
  if (!/^(?:0|[1-9][0-9]{0,9})(?![\s\S])/.test(raw) || Number(raw) > max) fail(label)
  return Number(raw)
}

// Only the original single String DataValue belonging to DwarfRabbit.TYPE.
// One DataValue is not a complete entity-metadata packet: there is no entity
// ID, list terminator, other serializer, or renderer/gameplay consumer here.
function makePw2TfDwarfRabbitVariantInstaller (manifest, samples) {
  if (!Buffer.isBuffer(manifest) || !manifest.length || manifest.length > PW2_TF_DWARF_RABBIT_VARIANT_MAX_MANIFEST) {
    fail('native writer manifest size')
  }
  const lines = manifest.toString('latin1').split('\n')
  if (lines.shift() !== header || lines.pop() !== '' || lines.length !== colors.length) fail('native writer manifest table')
  if (!samples || Object.getPrototypeOf(samples) !== Object.prototype ||
      Reflect.ownKeys(samples).length !== colors.length) fail('expected all three original DataValue bodies')

  const byName = new Map()
  const byId = new Map()
  let metadata
  const observations = Object.freeze(lines.map((line, i) => {
    const fields = line.split('\t')
    const [name, rawId, texture, rawAccessorId, rawSerializerId, file, rawLength, sha256] = fields
    if (fields.length !== 8 || name !== PW2_TF_DWARF_RABBIT_VARIANT_NAMES[i] || file !== PW2_TF_DWARF_RABBIT_VARIANT_FILES[i] ||
        texture !== 'twilightforest:textures/model/bunny' + colors[i] + '.png') fail('native variant name, file or texture')
    const id = number(rawId, MAX_INT, 'native Forge variant ID')
    const accessorId = number(rawAccessorId, 254, 'native accessor ID')
    const serializerId = number(rawSerializerId, MAX_INT, 'native serializer ID')
    if (serializerId !== STRING_SERIALIZER_ID) fail('expected original String serializer')
    const byteLength = number(rawLength, PW2_TF_DWARF_RABBIT_VARIANT_MAX_BODY, 'native body length')
    if (byId.has(id)) fail('duplicate native Forge variant ID')
    if (!metadata) metadata = Object.freeze({ accessorId, serializerId })
    else if (metadata.accessorId !== accessorId || metadata.serializerId !== serializerId) fail('inconsistent native accessor or serializer')
    const body = Object.getOwnPropertyDescriptor(samples, file)?.value
    if (!byteLength || !Buffer.isBuffer(body) || body.length !== byteLength || !/^[0-9a-f]{64}$/.test(sha256) ||
        createHash('sha256').update(body).digest('hex') !== sha256) fail('native DataValue size or digest: ' + file)

    const reader = new Reader(body)
    const wireAccessorId = reader.byte()
    const wireSerializerId = reader.count(MAX_INT)
    const wireName = reader.bytes(64)
    reader.finish()
    if (wireAccessorId !== accessorId || wireSerializerId !== serializerId || !wireName.equals(Buffer.from(name, 'utf8'))) {
      fail('native DataValue accessor, serializer or variant differs: ' + file)
    }
    if (!body.equals(Buffer.concat([Buffer.of(accessorId), integer(serializerId), str(name)]))) {
      fail('noncanonical native DataValue: ' + file)
    }
    const variant = Object.freeze({ id, name, texture })
    byName.set(name, variant)
    byId.set(id, variant)
    return Object.freeze({ file, variant, byteLength, sha256 })
  }))

  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== byName.size ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) fail('expected full snapshot without remaps')
    for (const [name, variant] of byName) {
      if (snapshot.entries.get(name) !== variant.id) fail('snapshot differs from original Forge authority: ' + name)
    }
    return Object.freeze({
      registry: PW2_TF_DWARF_RABBIT_VARIANT_REGISTRY,
      count: byName.size,
      metadata,
      observations,
      getByName: name => byName.get(name),
      getById: id => byId.get(id)
    })
  }
}

module.exports = {
  PW2_TF_DWARF_RABBIT_VARIANT_REGISTRY,
  PW2_TF_DWARF_RABBIT_VARIANT_MAX_MANIFEST,
  PW2_TF_DWARF_RABBIT_VARIANT_MAX_BODY,
  PW2_TF_DWARF_RABBIT_VARIANT_FILES,
  PW2_TF_DWARF_RABBIT_VARIANT_NAMES,
  makePw2TfDwarfRabbitVariantInstaller
}
