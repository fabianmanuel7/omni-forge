'use strict'

const { signedVarInt, optionalNbtHex } = require('./create-rail-wire')

const TEAM = Object.freeze(['false', 'true', 'default'])
const AUTO = Object.freeze(['default', 'disabled', 'enabled', 'no_toast', 'invisible'])

function utf (r) {
  const value = r.string(32767 * 4)
  if (value.length > 32767) throw new Error('Oversized FTB quest text')
  return value
}

// FriendlyByteBuf.writeVarLong: native signed int64, persisted as exact decimal
// text in FTB observations so JSON cannot truncate it to 53 bits.
function readFtbQuestVarLong (r) {
  let n = 0n
  for (let i = 0; i < 10; i++) {
    const b = r.byte()
    if (i === 9 && b > 1) throw new Error('Invalid FTB quest VarLong')
    n |= BigInt(b & 127) << BigInt(7 * i)
    if (!(b & 128)) {
      if (i && b === 0) throw new Error('Non-canonical FTB quest VarLong')
      return BigInt.asIntN(64, n).toString()
    }
  }
  throw new Error('Oversized FTB quest VarLong')
}

function readFtbQuestItemType (r) {
  // Not vanilla ItemStack: FTB's exact Forge writer may carry a second
  // independent ForgeCaps compound, and has no stack count or present bit.
  const itemId = signedVarInt(r)
  if (itemId === -1) return null
  if (itemId < 0) throw new Error('Invalid FTB quest item type ID')
  return { itemId, tag: optionalNbtHex(r), forgeCaps: optionalNbtHex(r) }
}
function tristateFlags (mask, has, value) {
  if (!(mask & has) && (mask & value)) throw new Error('Non-canonical FTB ItemTask tristate')
  return mask & has ? (mask & value ? 'true' : 'false') : 'default'
}
const taskBodies = Object.freeze({
  'ftbquests:item': r => {
    const mask = r.count(511)
    const item = readFtbQuestItemType(r)
    return {
      item,
      count: mask & 1 ? readFtbQuestVarLong(r) : '1',
      consumeItems: tristateFlags(mask, 2, 4),
      onlyFromCrafting: tristateFlags(mask, 8, 16),
      matchNbt: tristateFlags(mask, 32, 64),
      weakNbtMatch: Boolean(mask & 128),
      taskScreenOnly: Boolean(mask & 256)
    }
  },
  'ftbquests:advancement': r => ({ advancement: r.resource(), criterion: utf(r) }),
  'ftbquests:checkmark': () => ({}),
  'ftbquests:kill': r => ({ entity: r.resource(), count: readFtbQuestVarLong(r) }),
  'ftbquests:stat': r => ({ stat: r.resource(), value: signedVarInt(r) }),
  'ftbquests:structure': r => ({ structure: utf(r) }),
  'ftbquests:biome': r => ({ biome: utf(r) }),
  'ftbquests:location': r => ({
    dimension: r.resource(), ignoreDimension: r.bool(),
    x: signedVarInt(r), y: signedVarInt(r), z: signedVarInt(r),
    width: signedVarInt(r), height: signedVarInt(r), depth: signedVarInt(r)
  }),
  'ftbquests:gamestage': r => ({ stage: utf(r) }),
  'ftbquests:decursiostage': r => ({ stage: utf(r) })
})
const rewardBodies = Object.freeze({
  'ftbquests:item': r => ({ item: readFtbQuestItemType(r), count: signedVarInt(r), randomBonus: signedVarInt(r), onlyOne: r.bool() }),
  'ftbquests:xp': r => ({ xp: signedVarInt(r) }),
  // Pure data; never execute or report these commands.
  'ftbquests:command': r => ({ command: utf(r), elevatePerms: r.bool(), silent: r.bool() }),
  'ftbquests:gamestage': r => ({ stage: utf(r), remove: r.bool() }),
  'ftbquests:decursiostage': r => ({ stage: utf(r), remove: r.bool() })
})

const pw2Tasks = Object.freeze({
  'ftbquests:dimension': r => ({ dimension: r.resource() }),
  'ftbquests:observation': r => ({ timer: readFtbQuestVarLong(r), observeType: r.count(6), toObserve: utf(r) })
})
const pw2Rewards = Object.freeze({
  'ftbquests:xp_levels': r => ({ xpLevels: signedVarInt(r) }),
  'ftbquests:random': (r, readRewardRef) => readRewardRef(r),
  'ftbquests:loot': (r, readRewardRef) => readRewardRef(r)
})

function readPackFtbTask (r, type, { readFtbQuestObject, readEntityVis } = {}) {
  const bodies = readEntityVis && Object.hasOwn(pw2Tasks, type) ? pw2Tasks : taskBodies
  if (!Object.hasOwn(bodies, type)) throw new Error('Unsupported FTB quest task type ' + type)
  if (typeof readFtbQuestObject !== 'function') throw new Error('Missing FTB task shared graph reader')
  const task = { ...readFtbQuestObject(r), type, optionalTask: r.bool() }
  if (readEntityVis) task.visibility = readEntityVis(r)
  Object.assign(task, bodies[type](r))
  if (readEntityVis && type === 'ftbquests:observation') task.observationVisibility = readEntityVis(r)
  if (readEntityVis && type === 'ftbquests:kill') {
    task.useTag = r.bool()
    task.killVisibility = readEntityVis(r)
  }
  return task
}

function readPackFtbReward (r, type, { readFtbQuestObjectBase, readRewardRef } = {}) {
  const bodies = readRewardRef && Object.hasOwn(pw2Rewards, type) ? pw2Rewards : rewardBodies
  if (!Object.hasOwn(bodies, type)) throw new Error('Unsupported FTB quest reward type ' + type)
  if (typeof readFtbQuestObjectBase !== 'function') throw new Error('Missing FTB reward shared graph reader')
  return {
    ...readFtbQuestObjectBase(r), type,
    team: TEAM[r.count(TEAM.length - 1)],
    autoClaim: AUTO[r.count(AUTO.length - 1)],
    excludeFromClaimAll: r.bool(), ignoreRewardBlocking: r.bool(),
    ...bodies[type](r, readRewardRef)
  }
}
module.exports = {
  readPackFtbTask, readPackFtbReward, readFtbQuestItemType, readFtbQuestVarLong,
  TASK_TYPES: Object.freeze(Object.keys(taskBodies)), REWARD_TYPES: Object.freeze(Object.keys(rewardBodies))
}
