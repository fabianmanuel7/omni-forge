'use strict'

// PW2 9.3.0: aether-1.20.1-1.5.2-neoforge, nested Nitrogen internals 1.0.12.
// Clientbound observations only: no player actions, send path or history by entity ID.
const { Reader } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const CHANNEL = 'aether:main'
const i32 = r => r.take(4).readInt32BE()
function uuid (r) {
  const hex = r.take(16).toString('hex')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
function speed (r) {
  const n = r.take(8).readDoubleBE()
  if (!Number.isFinite(n)) throw new Error('Invalid Aether velocity')
  return n
}

// The capability constructors supply these exact keys. Type.ordinal() is an
// int32, not a VarInt. Only SyncEntityPacket prefixes an entity ID.
const fields = {
  41: {
    setHitting: 3, setMoving: 3, setJumping: 3, setGravititeJumpActive: 3,
    setGoldenDartCount: 0, setPoisonDartCount: 0, setEnchantedDartCount: 0,
    setRemedyStartDuration: 0, setAttackedWithInvisibility: 3, setInvisibilityEnabled: 3,
    setWearingInvisibilityCloak: 3, setLifeShardCount: 0, setLastRiddenMoa: 4,
    setShouldSyncBetweenClients: 3
  },
  42: { setEternalDay: 3 },
  43: { setPhoenixArrow: 3 }
}
function sync (r, id) {
  const entityId = id === 42 ? null : i32(r)
  const field = r.bytes(40).toString('latin1') // exact ASCII: never normalize or strip a BOM
  const type = i32(r)
  if (!Object.hasOwn(fields[id], field) || fields[id][field] !== type) {
    throw new Error('Invalid Aether capability field or type')
  }
  const value = !r.bool() ? null : type === 0 ? i32(r) : type === 3 ? r.bool() : uuid(r)
  const kind = id === 41 ? 'playerSync' : id === 42 ? 'timeSync' : 'phoenixArrowSync'
  return { kind, entityId, field, value }
}

function cosmetic (r, id) {
  const perk = id <= 3 ? 'developerGlow' : id <= 7 ? 'halo' : 'moaSkin'
  const op = id - (id <= 3 ? 1 : id <= 7 ? 5 : 8)
  if (op === 1) return { kind: 'perkRemove', perk, playerUuid: uuid(r) }
  function entry () {
    const playerUuid = uuid(r)
    if (perk === 'moaSkin') {
      return Object.freeze({ playerUuid, moaUuid: r.bool() ? uuid(r) : null, skinId: r.string(512) })
    }
    return Object.freeze({ playerUuid, hexColor: r.string(512) })
  }
  if (op === 0) return { kind: 'perkApply', perk, ...entry() }
  const n = r.count(4096) // local memory bound, in addition to Reader's 1 MiB cap
  const entries = []
  const seen = new Set()
  for (let i = 0; i < n; i++) {
    const row = entry()
    if (seen.has(row.playerUuid)) throw new Error('Duplicate Aether perk owner')
    seen.add(row.playerUuid)
    entries.push(row)
  }
  return { kind: 'perkSync', perk, entries: Object.freeze(entries) }
}

function decode (r, id) {
  if (id >= 41 && id <= 43) return sync(r, id)
  if (id >= 1 && id <= 10 && id !== 4) return cosmetic(r, id)
  switch (id) {
    case 0: return { kind: 'travel', displayAetherTravel: r.bool() }
    case 4: {
      const { value, size } = readForgeSlot(r.buffer, r.pos)
      r.take(size)
      return { kind: 'grabItem', item: value && Object.freeze(value) }
    }
    case 11: return { kind: 'cloudMinion', entityId: i32(r), rightId: i32(r), leftId: i32(r) }
    case 12: return { kind: 'healthReset', entityId: i32(r), value: i32(r) }
    case 13: return { kind: 'leavingAether', leaving: r.bool() }
    case 14: return { kind: 'moaInteract', playerId: i32(r), mainHand: r.bool() }
    case 15: {
      // Read the component as inert JSON; do not resolve translations, commands or links.
      const name = r.string(65536)
      const component = JSON.parse(name)
      if (component === null || (Array.isArray(component) && !component.length)) throw new Error('Invalid Aether altar name')
      return { kind: 'openSunAltar', name, timeScale: i32(r) }
    }
    case 16: return { kind: 'portalTravelSound' }
    case 17: return { kind: 'queenDialogue', queenId: i32(r) }
    case 18: return { kind: 'remountAerbunny', vehicleId: i32(r), aerbunnyId: i32(r) }
    case 19: return { kind: 'invisibility', playerId: i32(r), invisible: r.bool() }
    case 20: return { kind: 'setVehicle', passengerId: i32(r), vehicleId: i32(r) }
    case 21: return { kind: 'toolDebuff', debuffTools: r.bool() }
    case 22: return { kind: 'zephyrSnowballHit', entityId: i32(r), xSpeed: speed(r), zSpeed: speed(r) }
    default: throw new Error('Unsupported Aether clientbound discriminator ' + id)
  }
}

function createAetherProjection () {
  let closed = false
  return Object.freeze({
    read (frame, client) {
      if (closed) throw new Error('Aether projection closed')
      const r = new Reader(frame)
      const id = r.byte()
      const event = decode(r, id)
      r.finish()
      return Object.freeze({ id, ...event })
    },
    close () { closed = true }
  })
}

module.exports = { CHANNEL, createAetherProjection }
