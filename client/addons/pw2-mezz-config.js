'use strict'

const { createHash } = require('node:crypto')

const CHANNEL = 'mezz_config:server_config'
const VERSION = '2'
const FRAME_BYTES = 17
const HEADER = 'channel\tversion\tid\tdirection\tfile\tbytes\tsha256'
const CASES = [
  ['mezz-id-zero.bin', '0000000000000000000000000000000000'],
  ['mezz-id-order.bin', '0000112233445566778899aabbccddeeff'],
  ['mezz-id-extremes.bin', '0080000000000000007fffffffffffffff']
]
const NATIVE_FILES = Object.freeze(CASES.map(([file]) => file))
const validated = new WeakSet()

// Both Minecraft UUID halves admit all bit patterns. Only inspect framing:
// do not parse, copy, hash, retain or log a real server identifier.
function validatePw2MezzConfigIdentityFrame (payload) {
  if (!Buffer.isBuffer(payload) || payload.length !== FRAME_BYTES) throw new Error('Invalid MezzConfig identity frame size')
  if (payload[0] !== 0) throw new Error('Unexpected MezzConfig identity discriminator')
}

function verifyPw2MezzConfigNativeCapture (manifest, packets) {
  if (!Buffer.isBuffer(manifest) || manifest.length > 1024 ||
      manifest.some(n => n > 126 || (n < 32 && n !== 9 && n !== 10))) throw new Error('Invalid MezzConfig native declaration')
  if (!packets || typeof packets !== 'object' || Reflect.ownKeys(packets).length !== CASES.length) {
    throw new Error('Unexpected MezzConfig native specimen census')
  }
  const expected = [HEADER]
  for (const [file, hex] of CASES) {
    const bytes = Object.getOwnPropertyDescriptor(packets, file)?.value
    validatePw2MezzConfigIdentityFrame(bytes)
    if (!bytes.equals(Buffer.from(hex, 'hex'))) throw new Error('Expected only synthetic MezzConfig native UUIDs')
    const hash = createHash('sha256').update(bytes).digest('hex')
    expected.push([CHANNEL, VERSION, '0', 'PLAY_TO_CLIENT', file, FRAME_BYTES, hash].join('\t'))
  }
  if (manifest.toString('ascii') !== expected.concat('').join('\n')) throw new Error('MezzConfig native declaration mismatch')
  const proof = Object.freeze({ observedId: 0, samples: CASES.length })
  validated.add(proof)
  return proof
}

// Passive ID 0 only. One bit per session, no network object and no response.
// ID 1 (synchronized config chunks) is deliberately an unsupported message.
function createPw2MezzConfigIdentitySession (proof) {
  if (!validated.has(proof)) throw new Error('MezzConfig native evidence required')
  let observed = false
  let closed = false
  return Object.freeze({
    receive (payload) {
      if (closed) throw new Error('MezzConfig session is closed')
      validatePw2MezzConfigIdentityFrame(payload)
      observed = true
      return undefined
    },
    hasIdentity: () => observed,
    disconnect () {
      observed = false
      closed = true
    }
  })
}

module.exports = { CHANNEL, VERSION, NATIVE_FILES, validatePw2MezzConfigIdentityFrame,
  verifyPw2MezzConfigNativeCapture, createPw2MezzConfigIdentitySession }
