'use strict'

const { Reader } = require('../codecs')

const MOD_ID = 'lootr'
const MOD_VERSION = '0.7.35.94'
const MOD_SHA256 = '01200ee5889e6bcc3c5fa8f32b7b49a4bd58e653699eeb655c6f2dd314e3ce51'
const CHANNEL = 'lootr:main_network_channel'
const CHANNEL_VERSION = '2'
const MAX_ENTRIES = 4096

function blockPos (wire) {
  return Object.freeze({
    x: Number(BigInt.asIntN(26, wire >> 38n)),
    y: Number(BigInt.asIntN(12, wire)),
    z: Number(BigInt.asIntN(26, wire >> 12n))
  })
}

function decodeLootrClientbound (packet) {
  const r = new Reader(packet)
  const id = r.count(255)
  if (id === 0 || id === 1) {
    const entityId = r.take(4).readInt32BE()
    r.finish()
    return Object.freeze({ kind: id === 0 ? 'open' : 'close', entityId })
  }
  if (id === 2) {
    const pos = blockPos(r.take(8).readBigUInt64BE())
    r.finish()
    return Object.freeze({ kind: 'model', pos })
  }
  throw new Error('Unimplemented Lootr clientbound packet ' + id)
}

function createLootrAdapter ({ maxEntries = MAX_ENTRIES, isKnownLootrCart = () => false } = {}) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > MAX_ENTRIES ||
      typeof isKnownLootrCart !== 'function') throw new TypeError('Invalid Lootr state configuration')
  const carts = new Map()
  const dirtySections = new Map()
  const keyOf = ({ x, y, z }) => x + ',' + y + ',' + z
  let modelUpdates = 0
  let cartEvents = 0
  function setRecent (map, key, value) {
    if (map.has(key)) map.delete(key)
    else if (map.size >= maxEntries) map.delete(map.keys().next().value)
    map.set(key, value)
  }
  function clearWorldState () {
    carts.clear()
    dirtySections.clear()
  }
  return Object.freeze({
    handler: Object.freeze({
      version: CHANNEL_VERSION,
      play (packet, client, report = () => {}) {
        const decoded = decodeLootrClientbound(packet)
        if (decoded.kind === 'model') {
          const { pos } = decoded
          const section = Object.freeze({ x: Math.floor(pos.x / 16), y: Math.floor(pos.y / 16), z: Math.floor(pos.z / 16) })
          const update = Object.freeze({ pos, section, generation: ++modelUpdates })
          setRecent(dirtySections, keyOf(section), update)
          report('lootr_model_invalidated', update)
          return
        }
        const { entityId, kind } = decoded
        const known = isKnownLootrCart(entityId, client) === true
        cartEvents++
        if (known) setRecent(carts, entityId, kind === 'open')
        report('lootr_cart_state', { entityId, opened: kind === 'open', applied: known })
        // This is a model update from the server, not an inventory action.
        // No client->server packets are written, regardless of recognition.
      }
    }),
    forgetCart: entityId => carts.delete(entityId),
    clearWorldState,
    state: () => ({
      cartEvents, modelUpdates,
      carts: new Map(carts),
      dirtySections: new Map(dirtySections)
    })
  })
}

module.exports = { MOD_ID, MOD_VERSION, MOD_SHA256, CHANNEL, CHANNEL_VERSION,
  blockPos, decodeLootrClientbound, createLootrAdapter }
