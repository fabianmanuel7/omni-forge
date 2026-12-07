'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'unearthed_journey:unearthed_journey'
const VERSION = '1'
const JAR_SHA256 = 'e7612a0b1c19e6108da3aae5af81aafea365fa8cd9a2dd6787228ed3f54322f6'
const MAX_PACKET_BYTES = 32
// The Forge encoder probe records these from the actual common-setup registry.
const SAVED_DATA_SYNC = 4
const PLAYER_VARIABLES_SYNC = 5

const GREEN_FLAME = Buffer.from('GreenFlameVar')
const EGG_SPAWNER = Buffer.from('eggspawner')
const SIT = Buffer.from('sit')

function compound (r) {
  // Minecraft 1.20.1 writes a TAG_Compound with an empty UTF root name.
  if (r.byte() !== 10 || r.take(2).readUInt16BE() !== 0) throw new Error('Invalid Unearthed Journey NBT root')
}

function booleanTagName (r) {
  if (r.byte() !== 1) throw new Error('Expected Unearthed Journey NBT byte tag')
  // All names are ASCII constants; compare bytes without decoding arbitrary strings.
  const length = r.take(2).readUInt16BE()
  return r.take(length)
}

function endCompound (r) {
  if (r.byte() !== 0) throw new Error('Expected Unearthed Journey end of NBT compound')
  r.finish()
}

function decodeUnearthedSync (packet) {
  if (!Buffer.isBuffer(packet) || packet.length > MAX_PACKET_BYTES) throw new Error('Invalid Unearthed Journey packet length')
  const r = new Reader(packet)
  switch (r.byte()) {
    case SAVED_DATA_SYNC: {
      const type = r.take(4).readInt32BE()
      if (type !== 0 && type !== 1) throw new Error('Unknown Unearthed Journey saved data type')
      compound(r)
      let result
      if (type === 0) {
        if (!booleanTagName(r).equals(GREEN_FLAME)) throw new Error('Unexpected Unearthed Journey map key')
        result = { kind: 'map', greenFlame: r.bool() }
      } else {
        result = { kind: 'world' }
      }
      endCompound(r)
      return result
    }
    case PLAYER_VARIABLES_SYNC: {
      compound(r)
      let eggSpawner
      let sit
      for (let i = 0; i < 2; i++) {
        const name = booleanTagName(r)
        if (name.equals(EGG_SPAWNER) && eggSpawner === undefined) eggSpawner = r.bool()
        else if (name.equals(SIT) && sit === undefined) sit = r.bool()
        else throw new Error('Unexpected or repeated Unearthed Journey player key')
      }
      endCompound(r)
      return { kind: 'player', eggSpawner, sit }
    }
    default:
      throw new Error('Unknown Unearthed Journey clientbound discriminator')
  }
}

const unearthedObserver = Object.freeze({
  version: VERSION,
  play (packet, _client, report) {
    const { kind } = decodeUnearthedSync(packet)
    report('pw2_unearthed_sync_observed', { kind, bytes: packet.length })
  }
})

module.exports = { CHANNEL, VERSION, JAR_SHA256, MAX_PACKET_BYTES, decodeUnearthedSync, unearthedObserver }
