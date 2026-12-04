'use strict'

const { decodeRailBody, optionalNbtHex, signedVarInt, uuid } = require('./create-rail-wire')
const MAX_CARRIAGES = 1024
const MAX_TRAINS = 4096
const MAX_TRAIN_BYTES = 8 * 1024 * 1024

function readBogey (r) {
  return { block: r.resource(), upsideDown: r.bool(), nbtHex: optionalNbtHex(r) }
}

function readCarriage (r) {
  const leading = readBogey(r)
  const trailing = r.bool() ? readBogey(r) : null
  return { leading, trailing, bogeySpacing: signedVarInt(r) }
}

function decodeCreateRailTrain (payload, { steamRails = true } = {}) {
  if (steamRails !== true && steamRails !== false) throw new Error('Expected exact rail integration choice')
  return decodeRailBody(payload, 87, r => {
    const add = r.bool()
    const trainId = uuid(r)
    if (!add) return { discriminator: 87, kind: 'train', add, trainId }
    const owner = r.bool() ? uuid(r) : null
    const carriages = r.list(readCarriage, MAX_CARRIAGES)
    const carriageSpacing = r.list(signedVarInt, MAX_CARRIAGES)
    const doubleEnded = r.bool()
    const component = r.string(32767)
    let name
    try { name = JSON.parse(component) } catch { throw new Error('Invalid Create train name component') }
    if (typeof name !== 'string' && (!name || typeof name !== 'object')) throw new Error('Invalid Create train name component')
    const icon = r.resource()
    const mapColorIndex = signedVarInt(r)
    const isHandcar = steamRails ? r.bool() : null
    return { discriminator: 87, kind: 'train', add, trainId, owner, carriages, carriageSpacing,
      doubleEnded, name, icon, mapColorIndex, isHandcar }
  })
}

// Per-connection passenger-independent replica of snapshot/add/remove data.
// Does not model or drive a train or apply unaudited later HUD/control packets.
function createRailTrainState (options) {
  const trains = new Map()
  let retainedBytes = 0
  return {
    observe (payload) {
      const value = decodeCreateRailTrain(payload, options)
      const previous = trains.get(value.trainId)
      if (value.add) {
        const bytes = retainedBytes - (previous?.size ?? 0) + payload.length
        if ((!previous && trains.size === MAX_TRAINS) || bytes > MAX_TRAIN_BYTES) throw new Error('Oversized retained Create trains')
        trains.set(value.trainId, { value, size: payload.length })
        retainedBytes = bytes
      } else if (previous) {
        trains.delete(value.trainId)
        retainedBytes -= previous.size
      }
      return value
    },
    trains: () => new Map([...trains].map(([id, { value }]) => [id, value])),
    reset () { trains.clear(); retainedBytes = 0 }
  }
}

module.exports = { decodeCreateRailTrain, createRailTrainState }
