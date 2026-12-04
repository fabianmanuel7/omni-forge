'use strict'

const { Reader } = require('../codecs')
const { installBaseRegistry } = require('../forge-stock')
const MOD_ID = 'questplaques'
const MOD_VERSION = '1.0.2'
const CHANNEL = 'questplaques:main'
const VERSION = '1'
const SOURCE = Object.freeze(['ftb_quests', 'custom_quests'])
const SOUND_REGISTRY = 'minecraft:sound_event'
const PLAQUE_SOUNDS = ['goal_complete', 'task_complete'].map(id => 'advancementplaques:ui.toast.' + id)

function installPlaqueSounds (snapshot) {
  if (!snapshot) throw new Error('Expected the audited plaque sound registry')
  const entries = new Map(snapshot.entries)
  const extensions = new Map()
  for (const key of PLAQUE_SOUNDS) {
    if (!entries.has(key)) throw new Error('Missing plaque sound: ' + key)
    extensions.set(key, entries.get(key))
    entries.delete(key)
  }
  const known = installBaseRegistry(SOUND_REGISTRY, { ...snapshot, entries })
  for (const [key, id] of extensions) {
    known.ids.set(id, key)
    known.identifiers.set(key, id)
  }
  return known
}

function decodeQuestCompletion (data) {
  const r = new Reader(data)
  if (r.count(255) !== 0) throw new Error('Unknown QuestPlaques message')
  const source = SOURCE[r.count(SOURCE.length - 1)]
  if (!source) throw new Error('Unknown QuestPlaques quest source')
  // Keep all 64 bits, including negative Java long values. The user-facing
  // string is the exact signed Java quest identifier, not a JS number.
  const questId = r.take(8).readBigInt64BE(0).toString()
  r.finish()
  return { source, questId }
}

function createQuestPlaquesAdapter () {
  let lastCompletion = null
  let observed = 0
  const handler = Object.freeze({
    version: VERSION,
    play (data, _client, report = () => {}) {
      lastCompletion = Object.freeze(decodeQuestCompletion(data))
      observed++
      // Headless equivalent of the graphical plaque. The state is a
      // notification, never a completion command or a reply to the server.
      report('quest_completion_notification', { ...lastCompletion, observed })
    }
  })
  return { handler, state: () => ({ lastCompletion, observed }) }
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, SOUND_REGISTRY, installPlaqueSounds, decodeQuestCompletion, createQuestPlaquesAdapter }
