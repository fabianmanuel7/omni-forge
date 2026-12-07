'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { takePw2DimensionNbt } = require('./pw2-login-frame-nbt')
const { PW2_DATAPACK_BATCH } = require('./pw2-datapack-batch')

const MAX_WORLDS = 64
const MAX_DISTANCE = 1024 // Laboratory upper bound, not a negotiated setting.
const INT_MAX = 0x7fffffff

// Match canonical ResourceLocation bytes, not a string normalized by a
// permissive UTF decoder (BOM, unchecked newline, etc.).
function resource (reader) {
  const value = reader.bytes(512).toString('latin1')
  if (!RESOURCE.test(value) || /\s/.test(value)) throw new Error('Invalid PW2 login resource')
  return value
}

function decodeDeathLocation (reader) {
  if (!reader.bool()) return null
  const dimension = resource(reader)
  const position = reader.take(8).readBigUInt64BE()
  return Object.freeze({
    dimension,
    x: Number(BigInt.asIntN(26, position >> 38n)),
    y: Number(BigInt.asIntN(12, position)),
    z: Number(BigInt.asIntN(26, position >> 12n))
  })
}

// ClientboundLoginPacket.m_5779_ (Minecraft 1.20.1, protocol 763):
// exact original packet body without length, packet ID, or compression
// headers. Lab-only; never consumes minecraft-protocol's named login event.
function inspectPw2LoginFrame (body) {
  const reader = new Reader(body)
  const entityId = reader.take(4).readInt32BE()
  const hardcore = reader.bool()
  const gameMode = reader.byte()
  const previousGameMode = reader.take(1).readInt8()
  if (gameMode > 3 || previousGameMode < -1 || previousGameMode > 3) throw new Error('Invalid PW2 login game mode')
  const count = reader.count(MAX_WORLDS)
  if (!count) throw new Error('Missing PW2 login worlds')
  const names = new Set()
  for (let i = 0; i < count; i++) {
    const world = resource(reader)
    if (names.has(world)) throw new Error('Repeated PW2 login world')
    names.add(world)
  }

  const dimensionStart = reader.pos
  const dimensionCodec = takePw2DimensionNbt(reader)
  const dimensionEnd = reader.pos
  const dimensionType = resource(reader)
  const worldName = resource(reader)
  if (!names.has(worldName)) throw new Error('Unadvertised PW2 login world')
  const seedHash = reader.take(8).readBigInt64BE()
  const maxPlayers = reader.count(INT_MAX)
  const viewDistance = reader.count(MAX_DISTANCE)
  const simulationDistance = reader.count(MAX_DISTANCE)
  const reducedDebug = reader.bool()
  const showDeathScreen = reader.bool()
  const debug = reader.bool()
  const flat = reader.bool()
  const deathLocation = decodeDeathLocation(reader)
  const portalCooldown = reader.count(INT_MAX)
  reader.finish()

  return Object.freeze({
    dimensionStart,
    dimensionEnd,
    dimensionCodec,
    metadata: Object.freeze({
      entityId, hardcore, gameMode, previousGameMode, worldNames: Object.freeze([...names]),
      dimensionType, worldName, seedHash, maxPlayers, viewDistance, simulationDistance,
      reducedDebug, showDeathScreen, debug, flat, deathLocation, portalCooldown
    })
  })
}

function decodePw2LoginFrame (body, advertisedNames) {
  // Complete the physical body checks, including the suffix, before invoking
  // any semantic parser or exposing any datapack registry projection.
  const { dimensionStart, dimensionEnd, dimensionCodec, metadata } = inspectPw2LoginFrame(body)
  return Object.freeze({
    dimensionStart,
    dimensionEnd,
    metadata,
    registries: PW2_DATAPACK_BATCH.decode(dimensionCodec, advertisedNames)
  })
}

module.exports = { inspectPw2LoginFrame, decodePw2LoginFrame }
