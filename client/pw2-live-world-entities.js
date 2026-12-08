'use strict'

const { Reader, RESOURCE } = require('./codecs')
const { claimPw2WorldEntityTypes, CART } = require('./pw2-live-world-entities-authority')
const { lostAetherAnimalKind, validateLostAetherAnimalSpawn } = require('./addons/pw2-lost-aether-animals')
const MAX = 4096
const MAX_EXTRA = 64 * 1024
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
function bad (s) { throw new Error('PW2 entity witness: ' + s) }
function id (n) { if (!Number.isInteger(n) || n < 0 || n > 0x7fffffff) bad('unsupported entity ID'); return n }
function uuid (s) { if (typeof s !== 'string' || s.length !== 36 || !uuidPattern.test(s)) bad('invalid UUID'); return s }
function name (s) { if (typeof s !== 'string' || s.length > 256 || /\s/.test(s) || !RESOURCE.test(s)) bad('invalid level name'); return s }
function list (xs) { if (!Array.isArray(xs) || xs.length > MAX) bad('packet list bound'); return xs }
function xyz (p) { if (![p.x, p.y, p.z].every(Number.isFinite)) bad('nonfinite spawn position') }
function uuidBytes (b) { const s = b.toString('hex'); return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-') }

// Unlike vanilla AddEntity, Forge writes a FIXED big-endian int for entityId.
// This validates the external envelope, NOT the private factory/additional spawn data.
function readPw2ForgeSpawnEnvelope (frame) {
  if (!Buffer.isBuffer(frame) || frame.length > MAX_EXTRA + 80) bad('Forge frame bound')
  const r = new Reader(frame)
  if (r.count(255) !== 0) bad('not Forge SpawnEntity')
  const typeId = r.count(0x7fffffff)
  const entityId = id(r.take(4).readInt32BE())
  const objectUUID = uuidBytes(r.take(16))
  xyz({ x: r.take(8).readDoubleBE(), y: r.take(8).readDoubleBE(), z: r.take(8).readDoubleBE() })
  r.take(3) // pitch/yaw/head yaw
  for (let i = 0; i < 3; i++) {
    if (Math.abs(r.take(2).readInt16BE()) > 31200) bad('out-of-range Forge producer motion')
  }
  const extraBytes = r.bytes(MAX_EXTRA).length
  r.finish()
  return Object.freeze({ entityId, objectUUID, typeId, extraBytes })
}

// Owner MUST call only after the same socket's Forge play-start and identity checks.
// Exposes packet facts, NOT a complete native ClientLevel or a channel capability.
function startPw2WorldEntityWitness (login, options) {
  const localId = id(login?.entityId)
  let level = Object.freeze({ dimension: name(login.worldName) })
  const lostAetherAnimals = options?.lostAetherAnimals === true
  const types = options === undefined ? null : claimPw2WorldEntityTypes(options?.session, options?.entityTypes)
  const facts = new Map()
  const byUuid = new Map()
  const profiles = new Set()
  function active () { if (!level) bad('closed or invalidated') }
  function discard (n) {
    const old = facts.get(n)
    if (old?.uuid) byUuid.delete(old.uuid)
    facts.delete(n)
  }
  function clear () { facts.clear(); byUuid.clear() }
  function close () { clear(); profiles.clear(); level = null }
  function put (n, kind, u, positive, typeId, extraBytes, typeName) {
    id(n)
    if (u != null) uuid(u)
    if (byUuid.has(u) && byUuid.get(u) !== n) bad('ambiguous UUID reuse')
    if (n === localId && kind !== 'local') bad('spawn collides with local player')
    discard(n)
    if (facts.size >= MAX) bad('entity storage bound')
    const row = Object.freeze({ id: n, level, kind, uuid: u, positive, typeId, extraBytes, typeName })
    facts.set(n, row)
    if (u != null) byUuid.set(u, n)
  }
  put(localId, 'local', null, true)
  function observe (event, packet) {
    active()
    try {
      switch (event) {
        case 'respawn':
          // A different dimension has a new level; same-dimension respawn may keep
          // remotes in native code. Forgetting them yields UNKNOWN, never absence.
          level = Object.freeze({ dimension: name(packet.worldName) })
          clear()
          put(localId, 'local', null, true)
          break
        case 'player_info':
          if (typeof packet.action !== 'object' || !packet.action) bad('missing player-info flags')
          if (packet.action.add_player) {
            for (const p of list(packet.data)) {
              if (typeof p.player?.name !== 'string' || !p.player.name.length || p.player.name.length > 16) bad('invalid player profile')
              profiles.add(uuid(p.uuid))
              if (profiles.size > MAX) bad('profile storage bound')
            }
          }
          break
        case 'player_remove':
          for (const u of list(packet.players)) profiles.delete(uuid(u))
          break
        case 'named_entity_spawn':
          xyz(packet)
          uuid(packet.playerUUID)
          if (!profiles.has(packet.playerUUID)) bad('player spawn missing PlayerInfo')
          put(packet.entityId, 'remote-player', packet.playerUUID, true)
          break
        case 'spawn_entity_experience_orb':
          xyz(packet)
          if (!Number.isInteger(packet.count) || packet.count < 0 || packet.count > 32767) bad('unsupported orb count')
          put(packet.entityId, 'experience-orb', null, true)
          break
        case 'spawn_entity':
          xyz(packet)
          if (types && packet.type === types.getByName(CART).id) bad('Lootr cart on non-Forge spawn path')
          if (types && lostAetherAnimals) {
            const type = types.getById(id(packet.type))
            const back = type && types.getByName(type.name)
            if (!type || type.id !== packet.type || back?.id !== type.id || back?.name !== type.name) {
              bad('vanilla type not in connected registry')
            }
            const kind = lostAetherAnimalKind(type.name)
            if (kind) {
              validateLostAetherAnimalSpawn(packet)
              put(packet.entityId, kind, uuid(packet.objectUUID), true, type.id, undefined, type.name)
              break
            }
          }
          // Raw type numbers come from this connection. Never treat them as a
          // fixed minecraft-data ID or infer a successful/canonical entity factory.
          clear(); profiles.clear() // unmodelled factory or multipart children
          put(packet.entityId, 'add-entity-envelope', packet.objectUUID, false, id(packet.type))
          break
        case 'custom_payload':
          name(packet.channel)
          if (!Buffer.isBuffer(packet.data)) bad('invalid custom payload')
          if (packet.channel === 'minecraft:brand') {
            // Matches the exact validated no-world-effect path in fml3.js.
            const r = new Reader(packet.data)
            r.string(1024); r.finish()
          } else if (packet.channel === 'fml:play' && Buffer.isBuffer(packet.data) && packet.data[0] === 0) {
            const p = readPw2ForgeSpawnEnvelope(packet.data)
            const type = types?.getById(p.typeId)
            if (types && !type) bad('Forge spawn type not in connected registry')
            if (type?.name === CART) {
              if (types.getByName(CART)?.id !== type.id || p.extraBytes !== 0) bad('unrecognized Lootr cart spawn')
              put(p.entityId, 'lootr-cart-spawn', p.objectUUID, true, p.typeId, 0, CART)
            } else {
              clear(); profiles.clear() // a custom factory and readSpawnData are arbitrary code
              put(p.entityId, 'forge-spawn-envelope', p.objectUUID, false, p.typeId, p.extraBytes)
            }
          } else {
            // An unaudited handler can change arbitrary entities or profiles.
            // Never reinterpret its bytes as a spawn, nor keep stale positives.
            clear(); profiles.clear()
          }
          break
        case 'entity_destroy':
          for (const n of list(packet.entityIds)) discard(id(n))
          break
        case 'collect':
          // Collected item may shrink, disappear, or be an XP orb. No fake remove.
          discard(id(packet.collectedEntityId))
          break
        case 'unload_chunk':
          // No position or chunk retention model here.
          clear()
          break
        default:
          bad('not a supported lifecycle event: ' + event)
      }
    } catch (e) { close(); throw e }
  }
  return Object.freeze({
    get level () { return level },
    observe,
    close,
    packetFact (n) { active(); return facts.get(id(n)) },
    getById (n) {
      active()
      const e = facts.get(id(n))
      if (!e?.positive) bad('entity presence or absence unproven')
      return e
    }
  })
}

module.exports = { startPw2WorldEntityWitness, readPw2ForgeSpawnEnvelope }
