'use strict'

// Passive PLAY notices only. No register changes, game actions, or replies.
const { Reader } = require('../codecs')
const { readField } = require('./pw2-passive-wire')
const ITEM_KEY = Buffer.from('minecraft:item')
const PAWS = new Set(['full', 'gibbous', 'half', 'crescent', 'new'].map(s => 'mowziesmobs:elokosa_paw_' + s))

function cooldown (r, items) {
  // Mowzie's 1.8.2 MessageAddInProgressCooldown.serialize uses the safe
  // IForgeFriendlyByteBuf.writeRegistryId form: registry name, then VarInt ID.
  if (!r.bytes(ITEM_KEY.length).equals(ITEM_KEY) || items?.registry !== 'minecraft:item' ||
      typeof items.getById !== 'function' || typeof items.getByName !== 'function') throw new Error('Invalid PW2 cooldown item registry')
  const id = r.count(0x7ffffffe)
  const row = items.getById(id)
  const reverse = row && items.getByName(row.name)
  if (row?.id !== id || !PAWS.has(row.name) || reverse?.id !== id || reverse.name !== row.name) {
    throw new Error('Unknown PW2 cooldown paw')
  }
  // PlayerCapabilityImp.loadPawCooldownsFromNBT: the start is usually
  // negative, the end is positive remaining time, and their difference
  // must be a non-negative signed config int. No timers are installed.
  const start = r.count(0xffffffff) | 0
  const end = r.count(0x7fffffff)
  if (!end || end < start || end - start > 0x7fffffff) throw new Error('Invalid PW2 cooldown interval')
  return { kind: 'mowzie-paw-cooldown', item: row.name, start, end }
}

function area (r) {
  // Twilight Forest 4.3.2508 AreaProtectionPacket: i32, n * 6 i32,
  // packed BlockPos. Keep the box count, not the protection coordinates.
  const boxes = r.take(4).readInt32BE()
  if (boxes < 0 || boxes > 4096 || r.buffer.length !== 13 + 24 * boxes) throw new Error('Invalid PW2 area size')
  for (let i = 0; i < boxes; i++) {
    const box = r.take(24)
    for (let axis = 0; axis < 12; axis += 4) {
      if (box.readInt32BE(axis) > box.readInt32BE(axis + 12)) throw new Error('Invalid PW2 area bounds')
    }
  }
  r.take(8)
  return { kind: 'twilight-area-protection', boxes }
}

// Jade 11.13.3 ServerPingPacket.write uses FriendlyByteBuf.writeUtf on
// PluginConfig.getServerConfigs(): '' or a JsonObject grouped by namespace.
// Validate only the wire settings; there is no HUD, disk write or ping reply.
function jadeConfig (text) {
  if (!text) return { kind: 'jade-config', present: false, namespaces: 0, options: 0 }
  function invalid () { throw new Error('Invalid PW2 Jade plugin configuration') }
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  let json
  try { json = JSON.parse(text) } catch { invalid() }
  if (!object(json)) invalid()
  let namespaces = 0
  let options = 0
  for (const [namespace, group] of Object.entries(json)) {
    if (++namespaces > 512 || !object(group) || namespace === '__proto__' ||
        !/^[a-z0-9_.-]{1,256}$/.test(namespace) || /\s/.test(namespace)) invalid()
    for (const [path, value] of Object.entries(group)) {
      if (++options > 4096 || path === '__proto__' || !/^[a-z0-9_./-]{1,256}$/.test(path) || /\s/.test(path) ||
          !(typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value))) invalid()
    }
  }
  // Each unquoted colon in this fixed-depth schema denotes one key.
  // A duplicate (including a differently escaped spelling) would vanish
  // during JSON.parse; reject it instead of silently choosing one value.
  let quoted = false
  let keys = 0
  for (let i = 0; i < text.length; i++) {
    if (quoted && text[i] === '\\') i++
    else if (text[i] === '"') quoted = !quoted
    else if (!quoted && text[i] === ':') keys++
  }
  if (keys !== namespaces + options) invalid()
  return { kind: 'jade-config', present: true, namespaces, options }
}

// PandaLib 0.5.2 CommonConfig + Falling Trees 0.13.2. Match the exact
// config key, not a path supplied by the server. NBTUtils converts *all*
// numbers to DoubleTag (including Java ints) and booleans to ByteTag.
const FALLING_TREES = Buffer.from('fallingtrees:fallingtrees_common')
const filter = { whitelistedTags: 'ids', whitelist: 'ids', blacklist: 'ids' }
const tree = { enabled: 'flag', requireTool: 'flag', allowedToolFilter: filter }
const common = {
  disableCrouchMining: 'flag', disableExtraToolDamage: 'flag', disableExtraFoodExhaustion: 'flag',
  treeLifetimeLength: 'float',
  dynamicMiningSpeed: { disable: 'flag', speedMultiplication: 'float', maxSpeedMultiplication: 'float' },
  trees: {
    genericTree: { ...tree, logFilter: filter, leavesFilter: filter,
      algorithm: { maxLeavesRadius: 'int', maxLogAmount: 'int', shouldIgnorePersistentLeaves: 'flag' } },
    verticalTree: { ...tree, filter }, chorusTree: tree, mushroomTree: tree
  }
}
function fallingTrees (r) {
  function bad () { throw new Error('Invalid PW2 Falling Trees common config') }
  if (r.buffer.length > 65536 || !r.bytes(FALLING_TREES.length).equals(FALLING_TREES) ||
      r.byte() !== 10 || r.take(2).readUInt16BE() !== 0) bad()
  let resources = 0
  let enabledTrees = 0
  function ascii (max) {
    const size = r.take(2).readUInt16BE()
    if (!size || size > max) bad()
    // Fields and resource locations are strict ASCII subsets of NBT MUTF-8.
    // latin1 leaves high bytes intact for rejection, unlike ascii decoding.
    return r.take(size).toString('latin1')
  }
  function list () {
    const type = r.byte()
    const size = r.take(4).readInt32BE()
    if (size < 0 || size > 1024 - resources || type !== (size ? 8 : 0)) bad()
    resources += size
    for (let i = 0; i < size; i++) {
      const key = ascii(256)
      if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(key) || /\s/.test(key) ||
          key.split(/[:/]/).some(part => !part || part === '.' || part === '..')) bad()
    }
  }
  // Descent follows the finite local schema, not arbitrary wire tags.
  function compound (schema) {
    const seen = new Set()
    for (let tag; (tag = r.byte()) !== 0;) {
      const key = ascii(64)
      if (!Object.hasOwn(schema, key) || seen.has(key)) bad()
      seen.add(key)
      const field = schema[key]
      if (field === 'flag' && tag === 1) {
        if (r.bool() && key === 'enabled') enabledTrees++
      } else if (field === 'ids' && tag === 9) {
        list()
      } else if ((field === 'int' || field === 'float') && tag === 6) {
        const n = r.take(8).readDoubleBE()
        if (n < 0 || !Number.isFinite(Math.fround(n)) ||
            (field === 'int' && (!Number.isInteger(n) || n > 0x7fffffff))) bad()
      } else if (typeof field === 'object' && tag === 10) compound(field)
      else bad()
    }
    if (seen.size !== Object.keys(schema).length) bad()
  }
  compound(common)
  return { kind: 'fallingtrees-config', enabledTrees, resources }
}

function readLoginExtra (channel, frame, items = undefined) {
  const r = new Reader(frame)
  const id = r.byte()
  let event
  if (channel === 'supplementaries:channel' && id === 33) {
    // 3.1.45 PickleData.onPlayerLogin and PicklePacket.handle relay two
    // flags plus a UUID. The shorter UUID-less form is sent by the client.
    event = { kind: 'supplementaries-pickle', on: r.bool(), isJar: r.bool() }
    r.take(16)
  } else if (channel === 'twilightforest:channel' && id === 0) {
    event = area(r)
  } else if (channel === 'mowziesmobs:net' && id === 16) {
    event = cooldown(r, items)
  } else if (channel === 'jade:networking' && id === 1) {
    event = jadeConfig(readField(r, 's'))
  } else if (channel === 'jade:networking' && id === 4) {
    event = { kind: 'jade-overlay', show: r.bool() }
  } else if (channel === 'jade:networking' && id === 0) {
    event = { kind: 'jade-data', tagBytes: readField(r, 'n')?.bytes ?? 0 }
  } else if (channel === 'pandalib:config_sync' && id === 0) {
    event = fallingTrees(r)
  } else if (channel === 'smallships:channel' && id === 14) {
    // Small Ships 2.0.2, ClientboundWindPacket: directions are signed.
    // Read both current and target weather without simulating the world.
    readField(r, 'f')
    const strength = readField(r, 'f')
    readField(r, 'f')
    const target = readField(r, 'f')
    if (strength < 0 || target < 0) throw new Error('Invalid PW2 wind strength')
    event = { kind: 'smallships-wind', transitionTicks: r.count(0x7fffffff) }
  } else if (channel === 'watut:main' && id === 0) {
    // WATUT 1.2.3 PacketNBTFromServer. Never retain peer status or UUIDs.
    const tag = readField(r, 'n')
    if (!tag) throw new Error('Invalid PW2 WATUT compound')
    event = { kind: 'watut-status', tagBytes: tag.bytes, empty: tag.empty }
  } else throw new Error('Unknown PW2 extra PLAY notice')
  r.finish()
  return Object.freeze({ event: Object.freeze(event) })
}

module.exports = { readLoginExtra }
