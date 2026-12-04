'use strict'

const MOD_ID = 'kubejs'
const MOD_VERSION = '2001.6.5-build.26'
const SYNC_STAGES = 'kubejs:sync_stages'
const ADD_STAGE = 'kubejs:add_stage'
const REMOVE_STAGE = 'kubejs:remove_stage'
const MAX_STAGES = 4096
const MAX_STAGE_BYTES = 1024
const MAX_PLAYERS = 64
const MAX_STATE_BYTES = 1024 * 1024

function readPlayerUuid (r) {
  const id = r.take(16).toString('hex')
  return id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

function readStage (r) {
  const stage = r.string(MAX_STAGE_BYTES)
  if (stage.length === 0 || /[\x00-\x1f\x7f]/.test(stage)) throw new Error('Invalid KubeJS stage label')
  return stage
}

function createKubeJsStageObserver () {
  const players = new Map()
  let updates = 0
  let retainedBytes = 0
  function replace (player, stages, complete) {
    const prior = players.get(player)?.bytes ?? 0
    if (!players.has(player) && players.size >= MAX_PLAYERS) throw new Error('Too many KubeJS stage subjects')
    const bytes = Array.from(stages).reduce((total, stage) => total + Buffer.byteLength(stage) + 24, 0)
    if (stages.size > MAX_STAGES || retainedBytes - prior + bytes > MAX_STATE_BYTES) throw new Error('Too much KubeJS stage state')
    players.set(player, { stages, complete, bytes })
    retainedBytes = retainedBytes - prior + bytes
    updates++
  }
  function sync (r) {
    const player = readPlayerUuid(r)
    const values = new Set(r.list(readStage, MAX_STAGES))
    r.finish()
    replace(player, values, true)
    return Object.freeze({ kind: 'kubejs_stage_sync', player, stages: Object.freeze([...values]), complete: true })
  }
  function delta (added) {
    return r => {
      const player = readPlayerUuid(r)
      const stage = readStage(r)
      r.finish()
      const prior = players.get(player)
      const complete = prior?.complete ?? false
      const values = new Set(prior?.stages)
      if (added) values.add(stage)
      else values.delete(stage)
      replace(player, values, complete)
      return Object.freeze({ kind: added ? 'kubejs_stage_added' : 'kubejs_stage_removed',
        player, stage, complete })
    }
  }
  return {
    readers: new Map([[SYNC_STAGES, sync], [ADD_STAGE, delta(true)], [REMOVE_STAGE, delta(false)]]),
    clear () { players.clear(); retainedBytes = 0 },
    state: () => ({ updates, players: new Map([...players].map(([player, value]) =>
      [player, Object.freeze({ complete: value.complete, stages: Object.freeze([...value.stages]) })])) })
  }
}
const createKubeJsNetworkReaders = () => createKubeJsStageObserver().readers

module.exports = { MOD_ID, MOD_VERSION, SYNC_STAGES, ADD_STAGE, REMOVE_STAGE,
  createKubeJsStageObserver, createKubeJsNetworkReaders }
