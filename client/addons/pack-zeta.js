'use strict'

const { Reader, integer } = require('../codecs')

const CHANNEL = 'zeta:main'
const VERSION = '1'
const MOD_VERSION = '1.0-31'
const JAR_SHA256 = 'cd1786902a79434f8fd762d741019d9c8a79725fef7e30a89c153c934e1e6a9e'
const IDS = Object.freeze({ playS2C: 0, playC2S: 1, loginS2C: 98, loginC2S: 99 })
const MAX_FLAGS = 8192

function readFlagPacket (bytes, id) {
  const r = new Reader(bytes)
  if (r.byte() !== id) throw new Error('Unexpected Zeta flag direction or phase')
  // Zeta serializes public fields by name, not by declaration order.
  const expectedHash = r.take(4).readInt32BE()
  const expectedLength = r.take(4).readInt32BE()
  if (expectedLength < 0 || expectedLength > MAX_FLAGS) throw new Error('Invalid Zeta flag count')
  const wordCount = r.count(Math.ceil(expectedLength / 64))
  const words = Array.from({ length: wordCount }, () => r.take(8).readBigUInt64BE())
  r.finish()
  if (wordCount && words[wordCount - 1] === 0n) throw new Error('Unexpected trailing zero in Zeta bitmap')
  const partial = expectedLength % 64
  if (partial && wordCount === Math.ceil(expectedLength / 64) && words[wordCount - 1] >> BigInt(partial)) {
    throw new Error('Zeta bitmap extends outside its declared flag set')
  }
  const enabled = []
  for (let i = 0; i < expectedLength && i < wordCount * 64; i++) {
    if (((words[Math.floor(i / 64)] >> BigInt(i % 64)) & 1n) === 1n) enabled.push(i)
  }
  return Object.freeze({ expectedHash, expectedLength, words: Object.freeze(words), enabled: Object.freeze(enabled) })
}

function decodeZetaClientbound (bytes, phase) {
  if (phase !== 'login' && phase !== 'play') throw new Error('Invalid Zeta receiver phase')
  return readFlagPacket(bytes, phase === 'login' ? IDS.loginS2C : IDS.playS2C)
}

function compileZetaLocalFlags (flags) {
  if (!(flags instanceof Map) || flags.size > MAX_FLAGS) throw new Error('Zeta requires a bounded explicit local flag map')
  const names = [...flags.keys()]
  for (const name of names) {
    if (typeof name !== 'string' || !name.length || name.length > 512 || typeof flags.get(name) !== 'boolean') {
      throw new Error('Invalid local Zeta flag')
    }
  }
  names.sort() // Java String.compareTo compares UTF-16 code units.
  let hash = 1
  const words = new Array(Math.ceil(names.length / 64)).fill(0n)
  for (let i = 0; i < names.length; i++) {
    const name = names[i]
    let stringHash = 0
    for (let j = 0; j < name.length; j++) stringHash = (Math.imul(31, stringHash) + name.charCodeAt(j)) | 0
    hash = (Math.imul(31, hash) + stringHash) | 0
    if (flags.get(name)) words[Math.floor(i / 64)] |= 1n << BigInt(i % 64)
  }
  while (words.length && words[words.length - 1] === 0n) words.pop()
  return Object.freeze({
    names: Object.freeze(names), expectedHash: hash, expectedLength: names.length, words: Object.freeze(words)
  })
}

function wireFlags (id, compiled) {
  const count = integer(compiled.words.length)
  const out = Buffer.alloc(9 + count.length + 8 * compiled.words.length)
  out[0] = id
  out.writeInt32BE(compiled.expectedHash, 1)
  out.writeInt32BE(compiled.expectedLength, 5)
  count.copy(out, 9)
  for (let i = 0; i < compiled.words.length; i++) out.writeBigUInt64BE(compiled.words[i], 9 + count.length + 8 * i)
  return out
}

const encodeZetaPlayUpdate = flags => wireFlags(IDS.playC2S, compileZetaLocalFlags(flags))

function createZetaObserver () {
  let login = null
  let play = null
  return Object.freeze({
    observe (bytes, phase) {
      const packet = decodeZetaClientbound(bytes, phase)
      if (phase === 'login') login = packet
      else play = packet
      return packet
    },
    state: () => ({ login, play })
  })
}

function createZetaChannelFromLocalFlags (flags) {
  const local = compileZetaLocalFlags(flags)
  let login = null
  let play = null
  const matching = packet => {
    if (packet.expectedLength !== local.expectedLength || packet.expectedHash !== local.expectedHash) {
      throw new Error('Zeta flag schema does not match the explicit local inventory')
    }
    return Object.freeze({ ...packet, enabledNames: Object.freeze(packet.enabled.map(i => local.names[i])) })
  }
  const handler = Object.freeze({
    version: VERSION,
    login (payload) {
      if (login !== null) throw new Error('Repeated Zeta login flag request')
      login = matching(decodeZetaClientbound(payload, 'login'))
      // Construct a genuine response only from the independent local flag
      // configuration. Never echo the advertised server flags or hash.
      return wireFlags(IDS.loginC2S, local)
    },
    play (payload, _client, report = () => {}) {
      play = matching(decodeZetaClientbound(payload, 'play'))
      report('zeta_flag_update_observed', { enabled: play.enabled.length, total: play.expectedLength })
    }
  })
  return Object.freeze({ handler, state: () => ({ login, play }) })
}

module.exports = {
  CHANNEL, VERSION, MOD_VERSION, JAR_SHA256, IDS, MAX_FLAGS, decodeZetaClientbound, compileZetaLocalFlags,
  encodeZetaPlayUpdate, createZetaObserver, createZetaChannelFromLocalFlags
}
