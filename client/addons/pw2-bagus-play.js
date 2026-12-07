'use strict'

const { Reader } = require('../codecs')

const BAGUS_CHANNEL = 'bagus_lib:channel'
const BAGUS_VERSION = '2'
const BAGUS_JAR_SHA256 = 'aeca001b9692235beb2a7c46cb110d55fc9ada0dbc8acff61dfa2f9e39158ffb'
const BAGUS_PLAY_IDS = Object.freeze([0, 2, 4, 5, 7, 8, 9, 10])
// This is a bounded headless projection, not a reproduction of Minecraft's UI.
const MAX_BAGUS_LABEL_BYTES = 4096
const MAX_BAGUS_RESOURCE_BYTES = 512
const MAX_BAGUS_PLAY_BYTES = 1 + 2 + MAX_BAGUS_LABEL_BYTES + 2 + MAX_BAGUS_RESOURCE_BYTES + 12
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

const int = r => r.take(4).readInt32BE()
const label = r => utf8.decode(r.bytes(MAX_BAGUS_LABEL_BYTES))

function resource (r) {
  // FriendlyByteBuf serializes ResourceLocation's canonical namespace:path.
  const name = r.bytes(MAX_BAGUS_RESOURCE_BYTES).toString('latin1')
  if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$(?![\s\S])/.test(name)) {
    throw new Error('Invalid Bagus Lib resource location')
  }
  return name
}

function finite (number) {
  if (!Number.isFinite(number)) throw new Error('Nonfinite Bagus Lib coordinates or scale')
  return number
}

function camera (r) {
  const distance = int(r)
  const duration = int(r)
  const amount = finite(r.take(4).readFloatBE())
  const dimension = resource(r)
  const x = finite(r.take(8).readDoubleBE())
  const y = finite(r.take(8).readDoubleBE())
  const z = finite(r.take(8).readDoubleBE())
  return { distance, duration, amount, dimension, position: Object.freeze({ x, y, z }) }
}

function decodePw2BagusPlay (payload) {
  if (!Buffer.isBuffer(payload) || payload.length < 1 || payload.length > MAX_BAGUS_PLAY_BYTES) {
    throw new Error('Invalid Bagus Lib PLAY frame length')
  }
  const r = new Reader(payload)
  const id = r.byte()
  let message
  switch (id) {
    case 0:
      message = { kind: 'camera', ...camera(r) }
      break
    case 2:
      message = { kind: 'entity-camera', entityId: int(r), ...camera(r) }
      break
    case 4:
      message = { kind: 'dialog', text: label(r) }
      break
    case 5:
      message = {
        kind: 'image-dialog', text: label(r), image: resource(r),
        width: int(r), height: int(r), scale: finite(r.take(4).readFloatBE())
      }
      break
    case 7:
      message = { kind: 'clear-dialogs' }
      break
    case 8:
      message = { kind: 'animation-start', entityId: int(r), animation: resource(r) }
      break
    case 9:
      message = { kind: 'animation-stop', entityId: int(r), animation: resource(r) }
      break
    case 10:
      message = { kind: 'animation-stop-all', entityId: int(r) }
      break
    // Stock call sites send 1 and 3 serverbound; neither is projected here.
    // 6 needs the stock ItemStack registry/NBT semantics.
    default:
      throw new Error('Unsupported Bagus Lib PLAY discriminator')
  }
  r.finish()
  return Object.freeze({ id, ...message })
}

module.exports = {
  BAGUS_CHANNEL, BAGUS_VERSION, BAGUS_JAR_SHA256, BAGUS_PLAY_IDS,
  MAX_BAGUS_LABEL_BYTES, MAX_BAGUS_RESOURCE_BYTES, MAX_BAGUS_PLAY_BYTES, decodePw2BagusPlay
}
