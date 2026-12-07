'use strict'

const { createHash } = require('node:crypto')

const CHANNEL = 'disenchanting_table:disenchanting_table'
const VERSION = '1'
const ID = 1
const SIZE = 9
const HEADER = 'channel\tversion\tid\tregisteredDirection\tsendDirection\tfile\tmask\texperienceCost\tbytes\tsha256'
const CASES = [
  ['disenchanting-config-all-off.bin', 0, 0],
  ['disenchanting-config-alternating.bin', 5, -2147483648],
  ['disenchanting-config-reverse.bin', 10, 2147483647],
  ['disenchanting-config-cross.bin', 3, 0x01020304],
  ['disenchanting-config-stock.bin', null, null]
]
const NATIVE_FILES = Object.freeze(CASES.map(([file]) => file))
const receipts = new WeakSet()

function validatedFlags (payload) {
  if (!Buffer.isBuffer(payload) || payload.length !== SIZE) throw new Error('Invalid Disenchanting Table config frame size')
  if (payload[0] !== ID) throw new Error('Unexpected Disenchanting Table config ID')
  const a = payload[1]; const b = payload[2]; const c = payload[3]; const d = payload[4]
  if ((a | b | c | d) > 1) throw new Error('Invalid Disenchanting Table config boolean')
  return a | (b << 1) | (c << 2) | (d << 3)
}

function projection (flags, cost) {
  return Object.freeze({
    automaticDisenchanting: Boolean(flags & 1),
    resetsRepairCost: Boolean(flags & 2),
    requiresExperience: Boolean(flags & 4),
    usesPoints: Boolean(flags & 8),
    experienceCost: cost
  })
}

function decodePw2DisenchantingConfig (payload) {
  return projection(validatedFlags(payload), payload.readInt32BE(5))
}

function verifyPw2DisenchantingNativeCapture (manifest, packets) {
  if (!Buffer.isBuffer(manifest) || manifest.length > 1600 ||
      manifest.some(c => c > 126 || (c < 32 && c !== 9 && c !== 10))) throw new Error('Invalid Disenchanting Table native manifest')
  if (!packets || typeof packets !== 'object' || Reflect.ownKeys(packets).length !== CASES.length) {
    throw new Error('Unexpected Disenchanting Table native evidence census')
  }
  const expected = [HEADER]
  for (const [file, expectedMask, expectedCost] of CASES) {
    const bytes = Object.getOwnPropertyDescriptor(packets, file)?.value
    const mask = validatedFlags(bytes)
    const cost = bytes.readInt32BE(5)
    if (expectedMask !== null && (mask !== expectedMask || cost !== expectedCost)) {
      throw new Error('Unexpected Disenchanting Table detached specimen values')
    }
    expected.push([CHANNEL, VERSION, ID, 'unspecified', 'PLAY_TO_CLIENT', file, mask, cost, SIZE,
      createHash('sha256').update(bytes).digest('hex')].join('\t'))
  }
  if (manifest.toString('ascii') !== expected.concat('').join('\n')) {
    throw new Error('Disenchanting Table native manifest mismatch')
  }
  const proof = Object.freeze({ channel: CHANNEL, version: VERSION, id: ID, specimenCount: CASES.length })
  receipts.add(proof)
  return proof
}

// This detached model stores two small numbers per active session. No live Java
// handler, disk writes, network responses, item synchronization or login changes.
function createPw2DisenchantingConfigSession (proof) {
  if (!receipts.has(proof)) throw new Error('Validated Disenchanting Table evidence required')
  let flags = -1
  let cost = 0
  let closed = false
  return Object.freeze({
    receive (payload) {
      if (closed) throw new Error('Disenchanting Table session is closed')
      const nextFlags = validatedFlags(payload)
      const nextCost = payload.readInt32BE(5)
      flags = nextFlags
      cost = nextCost
      return undefined
    },
    snapshot: () => flags === -1 ? null : projection(flags, cost),
    disconnect () {
      flags = -1
      cost = 0
      closed = true
    }
  })
}

module.exports = { CHANNEL, VERSION, NATIVE_FILES, decodePw2DisenchantingConfig,
  verifyPw2DisenchantingNativeCapture, createPw2DisenchantingConfigSession }
