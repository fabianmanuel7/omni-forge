'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { i32, finiteDouble, optionalNbtHex, signedVarInt } = require('./create-rail-wire')
const { readFtbQuestItemType, readPackFtbTask, readPackFtbReward } = require('./pack-ftb-quest-task-wire')

const FTB_QUEST_GRAPH_ID = 'ftbquests:sync_quests'
const MAX_NODES = 16384
const ROOT = '0000000000000000'
const id = r => r.take(8).toString('hex')
const utf = r => {
  const value = r.string(32767 * 3)
  if (value.length > 32767) throw new Error('Oversized FTB Quests text')
  return value
}
const strings = r => r.list(utf, 1024)
const enumByte = r => {
  const n = r.byte()
  if (n > 2) throw new Error('Invalid FTB Quests tristate')
  return n
}
const f32 = r => {
  const value = r.take(4).readFloatBE(0)
  if (!Number.isFinite(value)) throw new Error('Nonfinite FTB Quests float')
  return value
}
const weights = r => ({ passive: signedVarInt(r), monster: signedVarInt(r), boss: signedVarInt(r) })

function readFtbStack (r) {
  if (!r.bool()) return null
  return { registryId: r.count(0x7fffffff), count: r.take(1).readInt8(0), nbt: optionalNbtHex(r) }
}

function readFtbQuestObjectBase (r) {
  const flags = r.count(7)
  return { title: flags & 1 ? utf(r) : '', icon: flags & 2 ? readFtbStack(r) : null,
    tags: flags & 4 ? strings(r) : [] }
}

function readFtbQuestObject (r) {
  return { ...readFtbQuestObjectBase(r), disableToast: r.bool() }
}

const helpers = Object.freeze({ readFtbQuestObject, readFtbQuestObjectBase, readFtbStack })

// FTB Quests Entity Vis 1.13.0 appends these fields even for disabled icons.
// They are plain display metadata, never NBT to load or a skin URL to fetch.
function readEntityVis (r) {
  const enabled = r.bool()
  const entity = r.bytes(512).toString('latin1')
  if (entity && !RESOURCE.test(entity)) throw new Error('Invalid FTB Entity Vis resource')
  return { enabled, entity, size: f32(r), offsetX: f32(r), offsetY: f32(r), rotation: f32(r),
    spin: r.count(2), idle: r.count(2), walk: r.count(2), silhouette: r.count(3),
    useAsQuestIcon: r.bool(), nbt: utf(r), tagCycle: r.count(2), cycleSeconds: f32(r),
    skin: utf(r), slimArms: r.bool(), nameTag: utf(r) }
}

function readRoot (r) {
  return { ...readFtbQuestObject(r), emergencyItems: r.list(readFtbQuestItemType, 1024),
    emergencyItemsCooldown: signedVarInt(r), defaultPerTeamReward: r.bool(), defaultTeamConsumeItems: r.bool(),
    defaultRewardAutoClaim: r.count(3), defaultQuestShape: utf(r), defaultQuestDisableJei: r.bool(),
    dropLootCrates: r.bool(), lootCrateNoDrop: weights(r), disableGui: r.bool(), gridScale: finiteDouble(r),
    pauseGame: r.bool(), lockMessage: utf(r), progressionMode: r.count(2), detectionDelay: signedVarInt(r),
    dropBookOnDeath: r.bool(), showLockIcons: r.bool(), hideExcludedQuests: r.bool() }
}

function readTypes (r) {
  const byNumber = new Map()
  const byName = new Set()
  for (let n = r.count(1024); n > 0; n--) {
    const name = r.resource()
    const type = r.count(0x7fffffff)
    if (byNumber.has(type) || byName.has(name)) throw new Error('Repeated FTB Quests type mapping')
    byNumber.set(type, name)
    byName.add(name)
  }
  return byNumber
}

function typeOf (r, types) {
  const typeId = r.count(0x7fffffff)
  if (!types.has(typeId)) throw new Error('Unmapped FTB Quests node type ' + typeId)
  return types.get(typeId)
}

function readRewardTable (r, readLeaf, rewardTypes) {
  const base = readFtbQuestObjectBase(r)
  const filename = utf(r)
  const emptyWeight = f32(r)
  const lootSize = signedVarInt(r)
  const flags = r.count(15)
  return { ...base, filename, emptyWeight, lootSize, flags,
    weightedRewards: r.list(r => {
      const type = typeOf(r, rewardTypes)
      return { type, data: readLeaf('reward', type), weight: f32(r) }
    }, 1024),
    lootCrate: flags & 4 ? { id: utf(r), itemName: utf(r), color: i32(r), glow: r.bool(), drops: weights(r) } : null,
    lootTable: flags & 8 ? r.resource() : null }
}

function readChapterImage (r) {
  return { x: finiteDouble(r), y: finiteDouble(r), width: finiteDouble(r), height: finiteDouble(r),
    rotation: finiteDouble(r), image: utf(r), color: i32(r), alpha: i32(r), order: i32(r),
    hover: strings(r), click: utf(r), editorsOnly: r.bool(), alignToCorner: r.bool(), dependency: id(r) }
}

function readChapter (r, entityVis) {
  const base = readFtbQuestObject(r)
  const chapter = { ...base, filename: utf(r), subtitles: strings(r), defaultShape: utf(r),
    defaultQuestSize: finiteDouble(r), images: r.list(r => {
      const image = readChapterImage(r)
      if (entityVis) image.visibility = readEntityVis(r)
      return image
    }, 1024), defaultMinWidth: i32(r),
    progressionMode: r.count(2), flags: r.count(1023) }
  return { ...chapter, autoFocusId: chapter.flags & 256 ? id(r) : null }
}

function readQuest (r) {
  const base = readFtbQuestObject(r)
  const flags = r.count(524287) // bit 18 is hideLockIcon (no extra data)
  if (flags & 64) throw new Error('Unused FTB Quest flag')
  return { ...base, flags, hideUntilDepsComplete: enumByte(r), hideUntilDepsVisible: enumByte(r),
    hideDependencyLines: enumByte(r), hideTextUntilComplete: enumByte(r), subtitle: flags & 1 ? utf(r) : '',
    x: finiteDouble(r), y: finiteDouble(r), shape: utf(r), description: flags & 2 ? strings(r) : [],
    guidePage: flags & 8 ? utf(r) : '', minRequiredDependencies: signedVarInt(r), dependencyRequirement: r.count(3),
    dependencies: r.list(id, 4096), size: flags & 4 ? finiteDouble(r) : null,
    iconScale: flags & 131072 ? finiteDouble(r) : null,
    minWidth: flags & 512 ? signedVarInt(r) : null, invisibleUntilTasks: flags & 1024 ? signedVarInt(r) : null,
    progressionMode: r.count(2), maxCompletableDeps: signedVarInt(r),
    repeatCooldown: (flags & 24576) === 24576 ? i32(r) : null }
}

function readLink (r) {
  return { ...readFtbQuestObject(r), target: id(r), x: finiteDouble(r), y: finiteDouble(r), size: finiteDouble(r), shape: utf(r) }
}

function readPackFtbQuestGraph (r, { readTask = readPackFtbTask, readReward = readPackFtbReward, entityVis = false } = {}) {
  const taskTypes = readTypes(r)
  const rewardTypes = readTypes(r)
  const root = readRoot(r)
  const ids = new Map()
  const count = { chapters: 0, quests: 0, tasks: 0, rewards: 0, links: 0, tables: 0, groups: 1 }
  let bodies = 0
  const node = (kind) => {
    const key = id(r)
    if (ids.size >= MAX_NODES || key === ROOT || ids.has(key)) throw new Error('Invalid or repeated FTB Quests graph ID')
    ids.set(key, kind)
    count[kind]++
    return { id: key }
  }
  const rewardTables = r.list(() => node('tables'), 1024)
  const groups = [{ id: ROOT }, ...r.list(() => node('groups'), 256)]
  const children = (kind, types) => r.list(() => ({ type: typeOf(r, types), ...node(kind) }), 1024)
  for (const group of groups) {
    group.chapters = r.list(() => {
      const chapter = node('chapters')
      chapter.quests = r.list(() => ({ ...node('quests'), tasks: children('tasks', taskTypes),
        rewards: children('rewards', rewardTypes) }), 4096)
      chapter.links = r.list(() => node('links'), 4096)
      return chapter
    }, 1024)
  }
  let inlineDepth = 0
  const leafHelpers = entityVis ? Object.freeze({ ...helpers, readEntityVis, readRewardRef (r) {
    const table = id(r)
    if (table !== 'ffffffffffffffff') {
      if (table !== ROOT && ids.get(table) !== 'tables') throw new Error('Unmapped FTB reward table')
      return { table }
    }
    if (++inlineDepth > 12) throw new Error('FTB inline reward table nesting exceeds bound')
    const inline = readRewardTable(r, readLeaf, rewardTypes)
    inlineDepth--
    return { table, inline }
  } }) : helpers
  const readLeaf = (kind, type) => {
    const read = kind === 'task' ? readTask : readReward
    if (typeof read !== 'function') throw new Error('Unsupported FTB Quests ' + kind + ' ' + type)
    if (++bodies > MAX_NODES) throw new Error('Oversized FTB Quests subtype body list')
    const start = r.pos
    const data = read(r, type, leafHelpers)
    if (data === undefined || r.pos <= start) throw new Error('FTB Quests subtype body not decoded: ' + type)
    return data
  }
  for (const table of rewardTables) table.data = readRewardTable(r, readLeaf, rewardTypes)
  for (const group of groups.slice(1)) group.data = readFtbQuestObject(r)
  for (const group of groups) {
    for (const chapter of group.chapters) {
      chapter.data = readChapter(r, entityVis)
      for (const quest of chapter.quests) {
        quest.data = readQuest(r)
        if (entityVis) {
          quest.data.questVisSize = f32(r)
          quest.data.visibility = readEntityVis(r)
        }
        for (const task of quest.tasks) task.data = readLeaf('task', task.type)
        for (const reward of quest.rewards) reward.data = readLeaf('reward', reward.type)
      }
      for (const link of chapter.links) link.data = readLink(r)
    }
  }
  r.finish()
  return { kind: 'ftb_quests_graph', count, taskTypes, rewardTypes, root, groups, rewardTables }
}

function decodePackFtbQuestGraph (payload, leaves) {
  return readPackFtbQuestGraph(new Reader(payload), leaves)
}

module.exports = { FTB_QUEST_GRAPH_ID, readFtbQuestObject, readFtbQuestObjectBase, readFtbStack,
  readPackFtbQuestGraph, decodePackFtbQuestGraph }
