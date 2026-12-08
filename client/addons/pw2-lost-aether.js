'use strict'

// Detached only. This is deliberately NOT a channel/admission handler.
const { Reader } = require('../codecs')
const { lostAetherAnimalKind } = require('./pw2-lost-aether-animals')
const { startPw2WorldEntityWitness } = require('../pw2-live-world-entities')

const CHANNEL = 'lost_aether_content:main'
const VERSION = '1'
const MOD_SHA256 = '699cc6fed1ddf8f46becb169f0ffc38acf4a3e93fcdf7f7cdf1ce28deff15505'
const fields = Object.freeze({ WhaleFogTime: 'fogTime', PhoenixRiseTime: 'riseTime', InKingFight: 'inKingFight' })
const reject = what => { throw new Error('PW2 Lost Aether: ' + what) }

function readPw2LostAether (frame) {
  // Exact originating writer uses three fixed field names and types. Reject rather than approximate other valid NBT.
  if (!Buffer.isBuffer(frame) || !frame.length || frame.length > 96) reject('invalid frame size')
  const r = new Reader(frame)
  const index = r.byte()
  if (index === 0) {
    const entityId = r.take(4).readInt32BE()
    const wingType = r.take(1).readInt8()
    r.finish()
    return Object.freeze({ kind: 'wing', entityId, wingType })
  }
  if (index !== 1 || r.byte() !== 10 || r.take(2).readUInt16BE() !== 0) reject('not an unnamed player compound')
  const view = { kind: 'player' }
  let type
  while ((type = r.byte()) !== 0) {
    const field = r.take(r.take(2).readUInt16BE()).toString('latin1')
    if (!Object.hasOwn(fields, field) || Object.hasOwn(view, fields[field])) reject('unexpected or duplicate player field')
    const bool = field === 'InKingFight'
    if (type !== (bool ? 1 : 3)) reject('unexpected player field type')
    view[fields[field]] = bool ? r.bool() : r.take(4).readInt32BE()
  }
  r.finish()
  if (Object.keys(view).length !== 4) reject('incomplete player fields')
  return Object.freeze(view)
}

// The caller supplies verified PLAY login/world events as in the world's existing detached API.
// No callback may declare an entity to be an Animal simply by naming it; an unaudited spawn is unknown.
// The read-only player projection is tied to the exact witnessed local object/epoch, not a packet id supplied by a peer.
function startPw2LostAetherObservation (login, options) {
  const localId = login?.entityId
  const world = startPw2WorldEntityWitness(login, options && {
    session: options.session, entityTypes: options.entityTypes, lostAetherAnimals: true
  })
  let wingValues = new WeakMap() // spawn object identity, not the reusable entity ID or UUID
  let localValue = null
  function local () {
    const row = world.getById(localId)
    if (row.kind !== 'local' || row.level !== world.level) reject('no current local player')
    return row
  }
  function readLocal () {
    return localValue?.owner === local() ? localValue.value : null
  }
  function observeWorld (event, packet) {
    try { world.observe(event, packet) } finally {
      if (!world.level || !localValue || world.packetFact(localId) !== localValue.owner) localValue = null
    }
  }
  function receive (frame) {
    const next = readPw2LostAether(frame)
    if (next.kind === 'player') {
      localValue = Object.freeze({ owner: local(), value: next })
      return 'local-player-fields'
    }
    const row = world.getById(next.entityId)
    if (row.positive && row.level === world.level && row.uuid && row.kind === lostAetherAnimalKind(row.typeName)) {
      if (row.kind === 'lost-aether-wing-holder') {
        wingValues.set(row, Object.freeze({ level: row.level, entityId: row.id, uuid: row.uuid,
          typeName: row.typeName, wingType: next.wingType }))
        return 'observed-wing-fields'
      }
      if (row.kind === 'lost-aether-animal-without-wing-holder') return 'witnessed-non-holder'
    }
    if (row.positive && ['local', 'remote-player', 'experience-orb', 'lootr-cart-spawn'].includes(row.kind)) {
      return 'witnessed-non-animal' // The original only tries IWingedAnimal inside instanceof Animal.
    }
    // Never interpret an unobserved entity as absent or fabricate a holder.
    reject('wing capability ownership unproven')
  }
  function readWing (id) {
    const row = world.packetFact(id)
    // Undefined means no usable received observation, not wing type zero or an absent entity.
    return row && wingValues.get(row)
  }
  return Object.freeze({ observeWorld, receive, readLocal, readWing,
    close () { localValue = null; wingValues = new WeakMap(); world.close() } })
}
module.exports = { CHANNEL, VERSION, MOD_SHA256, readPw2LostAether, startPw2LostAetherObservation }
