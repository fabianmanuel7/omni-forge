'use strict'

const { Reader } = require('../codecs')
const { optionalNbtHex, signedVarInt, uuid, finiteDouble } = require('./create-rail-wire')

const FTB_STARTUP_IDS = Object.freeze({
  teams: 'ftbteams:sync_teams', history: 'ftbteams:sync_message_history', presence: 'ftbteams:update_presence',
  editor: 'ftbquests:sync_editor_permission', quests: 'ftbquests:sync_quests'
})
const TEAM_TYPES = ['player', 'party', 'server']
const TEAM_RANKS = ['enemy', 'none', 'ally', 'invited', 'member', 'officer', 'owner']
const PRIVACY = ['allies', 'private', 'public']
const MAX_COUNT = 4096

function text (r, limit = 32767) {
  const value = r.string(limit * 3)
  if (value.length > limit) throw new Error('Oversized FTB text')
  return value
}

function component (r) {
  let value
  try { value = JSON.parse(text(r, 65536)) } catch { throw new Error('Malformed FTB component') }
  if (value === null || !['string', 'object'].includes(typeof value)) throw new Error('Invalid FTB text component')
  // Team chat is potentially private; validate its wire form and discard it.
}

function signedVarLong (r) {
  let value = 0n
  for (let i = 0; i < 10; i++) {
    const b = r.byte()
    if (i === 9 && b > 1) throw new Error('Invalid FTB VarLong')
    value |= BigInt(b & 127) << BigInt(7 * i)
    if (b < 128) {
      if (i && b === 0) throw new Error('Noncanonical FTB VarLong')
      return BigInt.asIntN(64, value)
    }
  }
  throw new Error('Oversized FTB VarLong')
}

function takeList (r, limit, read) {
  const n = r.count(limit)
  for (let j = 0; j < n; j++) read()
  return n
}

function property (r) {
  const wireType = text(r, 64)
  const id = r.resource()
  switch (wireType) {
    case 'boolean': r.bool(); break
    case 'string': text(r); signedVarInt(r); text(r); break // regexp stays inert
    case 'string_list': takeList(r, 512, () => text(r)); break
    case 'int': signedVarInt(r); signedVarInt(r); signedVarInt(r); break
    case 'double': finiteDouble(r); finiteDouble(r); finiteDouble(r); break
    case 'color': signedVarInt(r); break
    case 'enum':
      text(r)
      takeList(r, 512, () => text(r))
      takeList(r, 512, () => { text(r); component(r) })
      break
    case 'privacy_mode': r.count(PRIVACY.length - 1); break
    default: throw new Error('Unsupported FTB Teams property type')
  }
  return { id, wireType, wireValue: text(r) }
}

function readTeam (r) {
  const id = uuid(r)
  if (r.bool()) uuid(r) // optional owner identity, not needed by this observer
  const type = TEAM_TYPES[r.count(TEAM_TYPES.length - 1)]
  const removed = r.bool()
  const props = new Set()
  const settings = {}
  const propertyCount = takeList(r, 512, () => {
    const { id, wireType, wireValue } = property(r)
    if (props.has(id)) throw new Error('Duplicate FTB Teams property')
    props.add(id)
    if (id === 'ftbteams:free_to_join' && wireType === 'boolean') settings.freeToJoin = wireValue === 'true'
    if (id === 'ftbteams:max_msg_history_size' && wireType === 'int' && /^-?\d{1,10}$/.test(wireValue)) {
      settings.maxMessageHistory = Number(wireValue)
    }
  })
  const memberIds = new Set()
  const rankCounts = {}
  const memberCount = takeList(r, MAX_COUNT, () => {
    const member = uuid(r)
    const rank = TEAM_RANKS[r.count(TEAM_RANKS.length - 1)]
    if (memberIds.has(member)) throw new Error('Duplicate FTB Teams member')
    memberIds.add(member)
    rankCounts[rank] = (rankCounts[rank] ?? 0) + 1
  })
  optionalNbtHex(r)
  return { id, type, removed, propertyCount, memberCount, rankCounts, settings }
}

function playerPresence (r) {
  const id = uuid(r)
  text(r) // do not expose the player name
  const online = r.bool()
  const teamId = uuid(r)
  optionalNbtHex(r)
  return { id, online, teamId }
}

function readTeams (r) {
  uuid(r) // manager id
  const teams = new Map()
  const teamCount = takeList(r, MAX_COUNT, () => {
    const { id, ...team } = readTeam(r)
    if (teams.has(id)) throw new Error('Duplicate FTB Teams team')
    teams.set(id, team)
  })
  let onlineCount = 0
  const players = new Set()
  const playerCount = takeList(r, MAX_COUNT, () => {
    const { id, online } = playerPresence(r)
    if (players.has(id)) throw new Error('Duplicate FTB Teams player')
    players.add(id)
    if (online) onlineCount++
  })
  const own = uuid(r)
  const fullSync = r.bool()
  if (fullSync && (!teams.has(own) || teams.get(own).removed)) throw new Error('FTB Teams full sync lacks local team')
  return { kind: 'ftb_teams_sync', teamCount, playerCount, onlineCount, fullSync, selfTeam: teams.get(own) ?? null }
}

function readHistory (r) {
  const messages = takeList(r, MAX_COUNT, () => { uuid(r); signedVarLong(r); component(r) })
  return { kind: 'ftb_teams_history', messages }
}

function readPresence (r) {
  const { online } = playerPresence(r)
  return { kind: 'ftb_teams_presence', online }
}

function readEditorPermission (r) { return { kind: 'ftb_quests_editor_permission', allowed: r.bool() } }

function packFtbStartupReceivers () {
  return new Map([[FTB_STARTUP_IDS.teams, readTeams], [FTB_STARTUP_IDS.history, readHistory],
    [FTB_STARTUP_IDS.presence, readPresence], [FTB_STARTUP_IDS.editor, readEditorPermission]])
}

function inspectFtbQuestTypeTables (payload) {
  const r = new Reader(payload)
  const types = () => {
    const map = new Map()
    const ids = new Set()
    takeList(r, 1024, () => {
      const key = r.resource()
      const v = r.count(0x7fffffff)
      if (map.has(key) || ids.has(v)) throw new Error('Duplicate FTB Quests type mapping')
      map.set(key, v)
      ids.add(v)
    })
    return map
  }
  const tasks = types()
  const rewards = types()
  if (r.pos >= payload.length) throw new Error('Missing FTB Quests body after type tables')
  // Diagnostic only, NOT a receive callback. The remaining object graph must
  // be understood end to end before registering this identifier.
  return { tasks, rewards, bytesBeforeRoot: r.pos, graphBytes: payload.length - r.pos }
}

module.exports = { FTB_STARTUP_IDS, packFtbStartupReceivers, inspectFtbQuestTypeTables }
