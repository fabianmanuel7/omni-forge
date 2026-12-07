'use strict'

const { Reader } = require('../codecs')
const { assertPw2DatapackNames, decodePw2DatapackSet } = require('./pw2-datapack-set')
const { takePw2DimensionNbt, MAX_BYTES } = require('./pw2-login-frame-nbt')

function checkEnvelope (bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 4 || bytes.length > MAX_BYTES) throw new Error('Invalid PW2 dimension frame size')
  const reader = new Reader(bytes)
  takePw2DimensionNbt(reader)
  reader.finish()
}

// Only the exact original field is an input. Verifying the native bytes
// also rules out duplicate keys normalized by the object decoder. No field
// bytes, original NBT graph or scratch encoder buffer are retained.
function decode (bytes, names) {
  assertPw2DatapackNames(names)
  checkEnvelope(bytes)
  const { proto } = require('prismarine-nbt')
  const value = proto.parsePacketBuffer('nbt', bytes)
  if (value.metadata.size !== bytes.length || !proto.createPacketBuffer('nbt', value.data).equals(bytes)) {
    throw new Error('PW2 dimension NBT did not round-trip exactly')
  }
  return decodePw2DatapackSet(value.data, names)
}

const PW2_DATAPACK_BATCH = Object.freeze({ assertNames: assertPw2DatapackNames, decode })

module.exports = { PW2_DATAPACK_BATCH }
