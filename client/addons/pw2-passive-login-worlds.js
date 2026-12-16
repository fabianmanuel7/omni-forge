'use strict'

// Passive PW2 9.3.0: Ribbits 3.0.5, Twilight Forest 4.3.2508, Bumblezone 7.20.1.
// The caller binds the local UUID from this session's login, never from the request.
const { Reader, RESOURCE } = require('../codecs')
const i32 = r => r.take(4).readInt32BE()
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

function ribbits (r, ownUuid) {
  // BufferUtils.writeUUIDList uses a fixed int, NOT a VarInt. The server
  // emits a set; never copy a remote player's UUID into the response.
  const count = i32(r)
  if (count < 0 || count > 4096 || count * 16 !== r.buffer.length - r.pos) {
    throw new Error('Invalid Ribbits supporter list length')
  }
  const enabled = new Set()
  for (let i = 0; i < count; i++) enabled.add(r.take(16).toString('hex'))
  if (enabled.size !== count) throw new Error('Duplicate Ribbits supporter UUID')
  const event = Object.freeze({ kind: 'ribbitsHatState', count })
  if (ownUuid == null) return { event }
  if (typeof ownUuid !== 'string' || !uuidPattern.test(ownUuid)) throw new Error('Invalid Ribbits local UUID')
  // ForgeSupporterHelper.notifyServerOfSupporterHatState sends #5, UUID,
  // boolean. The headless client uses RibbitOptionsJSON's default: no hat.
  const reply = Buffer.alloc(18)
  reply[0] = 5
  reply.write(ownUuid.replaceAll('-', ''), 1, 16, 'hex')
  return { event, reply }
}

function multiplier (r) {
  const n = r.take(8).readDoubleBE()
  if (!Number.isFinite(n) || n < 0) throw new Error('Invalid Twilight Forest XP multiplier')
  return n
}

function uncrafting (r) {
  const strings = () => Object.freeze(r.list(r => r.string(1024), 4096))
  return Object.freeze({
    kind: 'twilightUncrafting',
    uncraftingMultiplier: multiplier(r), repairingMultiplier: multiplier(r),
    allowShapeless: r.bool(), disabledUncrafting: r.bool(), disabledTable: r.bool(),
    disabledRecipes: strings(), flipRecipeList: r.bool(), disabledModids: strings(), flipModidList: r.bool()
  })
}

// Queen*TradesSyncPacket handlers use an unnamed network NBT compound.
// Read the exact nonrecursive record schemas; drop recipe detail after
// validating it. An idle client never opens a recipe viewer or makes a trade.
const invalidTrade = () => { throw new Error('Invalid Bumblezone queen trade') }
function nbtString (r, limit = 32) {
  const n = r.take(2).readUInt16BE()
  if (n > limit) invalidTrade()
  return r.take(n).toString('latin1') // keys and resource locations are ASCII only
}
function resource (r) {
  if (!RESOURCE.test(nbtString(r, 512))) invalidTrade()
}
function list (r, type, limit) {
  const tag = r.byte()
  const n = i32(r)
  if (n < 0 || n > limit || tag !== (n ? type : 0)) invalidTrade()
  return n
}
function fields (r, specs, required, stats) {
  let seen = 0
  let type
  while ((type = r.byte()) !== 0) {
    const key = nbtString(r)
    if (!Object.hasOwn(specs, key)) invalidTrade()
    const [bit, expected, read] = specs[key]
    if (type !== expected || (seen & bit)) invalidTrade()
    seen |= bit
    read(r, stats)
  }
  if ((seen & required) !== required) invalidTrade()
}
const positive = r => { if (i32(r) < 1) invalidTrade() }
const input = { t: [1, 8, resource], w: [2, 8, resource] }
const weighted = {
  t: [1, 8, resource],
  w: [2, 9, (r, stats) => {
    const n = list(r, 8, 16384)
    stats.items += n
    if (stats.items > 65536) invalidTrade()
    for (let i = 0; i < n; i++) resource(r)
  }],
  c: [4, 3, r => { const n = i32(r); if (n < 1 || n > 64) invalidTrade() }],
  xp: [8, 3, r => { if (i32(r) < 0) invalidTrade() }],
  w8: [16, 3, positive], tgw: [32, 3, positive]
}
const pair = {
  input: [1, 10, (r, stats) => fields(r, input, 2, stats)],
  output: [2, 9, (r, stats) => {
    const n = list(r, 10, 8192)
    stats.outputs += n
    if (stats.outputs > 32768) invalidTrade()
    for (let i = 0; i < n; i++) fields(r, weighted, 4 | 8 | 16 | 32, stats)
  }]
}
function queenTrades (r, id) {
  if (r.byte() !== 10 || nbtString(r) !== '' || r.byte() !== 9) invalidTrade()
  const main = id === 9
  if (nbtString(r) !== (main ? 'main_trades' : 'randomize_trades')) invalidTrade()
  const rows = list(r, main ? 10 : 8, 8192)
  const stats = { kind: main ? 'queenMainTrades' : 'queenRandomizeTrades', rows, outputs: 0, items: 0 }
  for (let i = 0; i < rows; i++) {
    if (main) fields(r, pair, 3, stats)
    else resource(r)
  }
  if (r.byte() !== 0) invalidTrade()
  return Object.freeze(stats)
}

function readLoginWorlds (channel, frame, ownUuid) {
  const r = new Reader(frame)
  const id = r.byte()
  let result
  if (channel === 'ribbits:messages' && id === 7) result = ribbits(r, ownUuid)
  else if (channel === 'twilightforest:channel' && id === 10) result = { event: uncrafting(r) }
  else if (channel === 'the_bumblezone:networking' && (id === 9 || id === 10)) result = { event: queenTrades(r, id) }
  else throw new Error('Unsupported PW2 login-world packet')
  r.finish()
  return result
}

module.exports = { readLoginWorlds }
