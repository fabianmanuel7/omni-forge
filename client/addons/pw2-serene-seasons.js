'use strict'

const { createHash } = require('node:crypto')
const { Reader } = require('../codecs')

const CHANNEL = 'sereneseasons:main'
const VERSION = '1'
const MAX_DIMENSION = 32767 // FriendlyByteBuf.writeUtf default; ResourceLocation.toString() is ASCII.
const MAX_FRAME = 1 + 3 + MAX_DIMENSION + 4
const MANIFEST_MAX = 2048
const HEADER = 'channel\tversion\tid\tregisteredDirection\tfile\tdimension\tticks\tbytes\tsha256'
const CASES = [
  ['serene-overworld-min.bin', 'minecraft:overworld', -2147483648],
  ['serene-nether-max.bin', 'minecraft:the_nether', 2147483647],
  ['serene-overworld-zero.bin', 'minecraft:overworld', 0]
]
const NATIVE_FILES = Object.freeze(CASES.map(([file]) => file))
const verified = new WeakSet()

function checkDimension (name) {
  if (typeof name !== 'string' || name.length > MAX_DIMENSION ||
      !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(name)) {
    throw new Error('Invalid Serene Seasons dimension')
  }
  return name
}

function decodePw2SereneSeasons (packet) {
  if (!Buffer.isBuffer(packet) || packet.length > MAX_FRAME) throw new Error('Invalid Serene Seasons frame')
  const r = new Reader(packet)
  if (r.byte() !== 1) throw new Error('Unexpected Serene Seasons ID')
  // Decode to latin1 after bounding the byte count. The resource grammar then rejects *all*
  // non-ASCII bytes, including a UTF-8 BOM, instead of normalizing malformed writer output.
  const dimension = checkDimension(r.bytes(MAX_DIMENSION).toString('latin1'))
  const ticks = r.take(4).readInt32BE()
  r.finish()
  return { dimension, ticks }
}

function verifyPw2SereneSeasonsNativeCapture (manifest, packets) {
  if (!Buffer.isBuffer(manifest) || manifest.length > MANIFEST_MAX ||
      manifest.some(n => n > 126 || (n < 32 && n !== 9 && n !== 10))) throw new Error('Invalid Serene Seasons manifest')
  const lines = manifest.toString('ascii').split('\n')
  if (lines.shift() !== HEADER || lines.pop() !== '' || lines.length !== CASES.length ||
      !packets || typeof packets !== 'object' || Reflect.ownKeys(packets).length !== CASES.length) {
    throw new Error('Unexpected Serene Seasons evidence census')
  }
  const observations = CASES.map(([file, dimension, ticks], i) => {
    const expected = [CHANNEL, VERSION, '1', 'unspecified', file, dimension, String(ticks), String(dimension.length + 6)]
    const fields = lines[i].split('\t')
    if (fields.length !== 9 || expected.some((v, j) => fields[j] !== v) || !/^[a-f0-9]{64}$/.test(fields[8])) {
      throw new Error('Unexpected Serene Seasons native registration or row')
    }
    const bytes = Object.getOwnPropertyDescriptor(packets, file)?.value
    if (!Buffer.isBuffer(bytes) || bytes.length !== dimension.length + 6 || createHash('sha256').update(bytes).digest('hex') !== fields[8]) {
      throw new Error('Serene Seasons native specimen size or hash mismatch')
    }
    const result = decodePw2SereneSeasons(bytes)
    if (result.dimension !== dimension || result.ticks !== ticks) throw new Error('Serene Seasons native reader mismatch')
    return Object.freeze({ file, dimension, ticks, bytes: bytes.length, sha256: fields[8] })
  })
  const receipt = Object.freeze({ channel: CHANNEL, version: VERSION, registeredIds: Object.freeze([1]),
    registeredDirection: 'unspecified', responses: 0, observations: Object.freeze(observations) })
  verified.add(receipt)
  return receipt
}

function createPw2SereneSeasonsSession (proof, lifecycle) {
  if (!verified.has(proof)) throw new Error('Expected verified Serene Seasons stock evidence')
  return createSeasonState(lifecycle)
}

// The caller provides the actual player's dimension on join/respawn, or
// null when absent. No writes, cross-dimension cache, or raw retention.
function createSeasonState (lifecycle) {
  let dimension = null
  let ticks = null
  let closed = false
  function disconnect () {
    closed = true
    dimension = null
    ticks = null
    lifecycle?.removeListener('end', disconnect)
  }
  lifecycle?.once('end', disconnect)
  const handler = Object.freeze({
    version: VERSION,
    play (payload, _client, report) {
      if (closed) throw new Error('Serene Seasons session is closed')
      const received = decodePw2SereneSeasons(payload)
      const applied = dimension !== null && received.dimension === dimension
      if (applied) ticks = received.ticks
      report('pw2_serene_seasons_sync', { ...received, applied })
    }
  })
  return Object.freeze({
    handler,
    setCurrentDimension (next) {
      if (closed) throw new Error('Serene Seasons session is closed')
      if (next !== null) checkDimension(next)
      if (next !== dimension) ticks = null
      dimension = next
    },
    getState: () => Object.freeze({ dimension, ticks }),
    disconnect
  })
}

// Canonical factory for the exact PW2 authenticated-as-offline lab
// candidate. The policy instantiates it per session; the connection
// verifies stock status before advertising anything to the server.
function createPw2LiveSereneSeasonsHandler () {
  const { handler, setCurrentDimension, getState, disconnect } = createSeasonState()
  return Object.freeze({ ...handler, setCurrentDimension, getState, disconnect })
}

module.exports = { CHANNEL, VERSION, MAX_FRAME, MANIFEST_MAX, NATIVE_FILES,
  decodePw2SereneSeasons, verifyPw2SereneSeasonsNativeCapture, createPw2SereneSeasonsSession,
  createPw2LiveSereneSeasonsHandler }
