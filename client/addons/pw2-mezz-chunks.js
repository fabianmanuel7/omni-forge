'use strict'

const { createHash } = require('node:crypto')
const { Reader } = require('../codecs')

const CHANNEL = 'mezz_config:server_config'
const VERSION = '2'
const MOD = 'jei'
const FILE = 'jei-server.ini'
const CATEGORY = 'permissions'
const NAMES = Object.freeze(['enableCheatModeForOp', 'enableCheatModeForCreative', 'enableCheatModeForGive'])
const FILES = Object.freeze(['mezz-chunks-native-a.bin', 'mezz-chunks-native-b.bin'])
const HEADER = 'channel\tversion\tid\tdirection\tmod\tschema\tcategory\tfields\tfile\tbytes\tsha256'
const MAX_CHUNK_BYTES = 256 // sole stock schema, three booleans
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const proofs = new WeakSet()

// The loaded stock schema has three BooleanSerializer fields. Do not
// interpret remote permission values as authority or act on them.
function readSchema (chunk) {
  const r = new Reader(chunk)
  if (r.take(4).toString('latin1') !== 'MZCF' || r.byte() !== 1) throw new Error('Invalid MezzConfig chunk envelope')
  const messageId = r.take(8).readBigInt64BE()
  const int = () => r.take(4).readInt32BE()
  const index = int()
  const count = int()
  const total = int()
  if (messageId <= 0n || index !== 0 || count !== 1 || total !== chunk.length - 25) {
    throw new Error('Unexpected MezzConfig stock chunk boundaries')
  }
  function string (max) {
    const n = int()
    if (n < 1 || n > max) throw new Error('Invalid MezzConfig string length')
    return UTF8.decode(r.take(n))
  }
  if (string(128) !== MOD || string(128) !== FILE || int() !== NAMES.length) throw new Error('Unsupported MezzConfig stock schema')
  let bits = 0
  let seen = 0
  for (let i = 0; i < NAMES.length; i++) {
    const category = string(128)
    const name = string(128)
    const value = string(5)
    const bit = NAMES.indexOf(name)
    if (category !== CATEGORY || bit === -1 || (seen & (1 << bit)) || (value !== 'true' && value !== 'false')) {
      throw new Error('Unexpected MezzConfig stock field or serializer')
    }
    seen |= 1 << bit
    if (value === 'true') bits |= 1 << bit
  }
  r.finish()
  return { messageId, bits }
}

function readFrame (packet) {
  if (!Buffer.isBuffer(packet) || !packet.length || packet.length > MAX_CHUNK_BYTES + 3) throw new Error('Invalid MezzConfig stock frame size')
  const r = new Reader(packet)
  if (r.byte() !== 1) throw new Error('Unexpected MezzConfig chunk discriminator')
  const info = readSchema(r.bytes(MAX_CHUNK_BYTES))
  r.finish()
  return info
}

function validatePw2MezzChunk (packet) { readFrame(packet) }

// Project only the known server settings after complete inner and outer framing checks.
// No message identifier or packet buffer escapes, and no value confers authority.
function decodePw2MezzJeiSettings (packet) {
  const { bits } = readFrame(packet)
  return Object.freeze(Object.fromEntries(NAMES.map((name, i) => [name, Boolean(bits & (1 << i))])))
}

function verifyPw2MezzChunkCapture (manifest, packets) {
  if (!Buffer.isBuffer(manifest) || !manifest.length || manifest.length > 2048 ||
      manifest.some(n => n > 126 || (n < 32 && n !== 9 && n !== 10))) throw new Error('Invalid native MezzConfig chunk manifest')
  if (!packets || Object.keys(packets).length !== FILES.length || FILES.some(f => !Object.hasOwn(packets, f))) {
    throw new Error('Unexpected MezzConfig chunk specimen census')
  }
  const lines = [HEADER]
  for (let i = 0; i < FILES.length; i++) {
    const file = FILES[i]
    const packet = packets[file]
    const info = readFrame(packet)
    if (info.messageId !== (i === 0 ? 1n : 0x7fffffffffffffffn) || info.bits !== (i === 0 ? 0b101 : 0b010)) {
      throw new Error('Expected synthetic MezzConfig chunk')
    }
    lines.push([CHANNEL, VERSION, '1', 'PLAY_TO_CLIENT', MOD, FILE, CATEGORY, NAMES.join(','),
      file, packet.length, createHash('sha256').update(packet).digest('hex')].join('\t'))
  }
  if (manifest.toString('latin1') !== lines.concat('').join('\n')) throw new Error('Unexpected native MezzConfig chunk manifest')
  const proof = Object.freeze({ channel: CHANNEL, version: VERSION, discriminator: 1, schemaCount: 1, fields: NAMES.length })
  proofs.add(proof)
  return proof
}

// Separate from the ID0 adapter and admission. The only projection is that
// a complete snapshot was received. No ID, flags, data or reply is kept.
function createPw2MezzChunkObserver (proof) {
  if (!proofs.has(proof)) throw new Error('Native MezzConfig chunk evidence required')
  let received = false
  let closed = false
  return Object.freeze({
    observe (packet) {
      if (closed) throw new Error('MezzConfig chunk observer closed')
      validatePw2MezzChunk(packet)
      received = true
    },
    hasSnapshot () { return received },
    disconnect () { closed = true; received = false }
  })
}

module.exports = { CHANNEL, VERSION, FILES, validatePw2MezzChunk, decodePw2MezzJeiSettings, verifyPw2MezzChunkCapture, createPw2MezzChunkObserver }
