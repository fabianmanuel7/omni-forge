'use strict'

const { Reader } = require('../codecs')

const MOD_ID = 'decursio_stages'
const MOD_VERSION = '1.20.1-0.1.1b'
const CHANNEL = 'decursio_stages:main'
const CHANNEL_VERSION = '7.0.x'
const SHA256 = 'de775b4670091b23cec6f94c39ebd303c5351ee4595368cad38bec7a918df73b'
const MAX_STAGES = 4096
const MAX_STAGE_CHARS = 64

// This applies only to the exact released 0.1.1b channel audited above. The
// mod's protocol string is a literal, not a range this code can negotiate.
function decodeDecursioClientbound (packet) {
  const reader = new Reader(packet)
  const id = reader.count(255)
  if (id === 0) {
    const count = reader.take(4).readInt32BE(0)
    if (count < 0 || count > MAX_STAGES) throw new Error('Invalid Decursio stage count')
    const stages = new Set()
    for (let i = 0; i < count; i++) {
      const name = reader.string(MAX_STAGE_CHARS * 3)
      if (name.length > MAX_STAGE_CHARS) throw new Error('Decursio stage name exceeds Java UTF-16 limit')
      stages.add(name.toLowerCase())
    }
    reader.finish()
    return Object.freeze({ kind: 'stages', stages: Object.freeze([...stages]) })
  }
  if (id === 1) {
    const windowId = reader.take(4).readInt32BE(0)
    reader.finish()
    if (windowId < 0 || windowId > 255) throw new Error('Invalid Decursio window ID')
    return Object.freeze({ kind: 'restrict_menu', windowId })
  }
  if (id === 2) throw new Error('Decursio SaveRestriction is serverbound only')
  throw new Error('Unimplemented Decursio packet ID ' + id)
}

function createDecursioStagesAdapter () {
  let stages = Object.freeze([])
  let windowId = null
  let snapshots = 0
  const handler = Object.freeze({
    version: CHANNEL_VERSION,
    play (packet, _client, report = () => {}) {
      const update = decodeDecursioClientbound(packet)
      if (update.kind === 'stages') {
        stages = update.stages
        snapshots++
        report('decursio_stages_synced', { count: stages.length, snapshots, stages: [...stages] })
      } else {
        // The audited command sends the server's existing window counter; it
        // does not establish a new inventory on the server. Model the local
        // screen read-only and don't send inventory actions or save changes.
        windowId = update.windowId
        report('decursio_restrict_menu_observed', { windowId })
      }
    }
  })
  return Object.freeze({
    handler,
    state: () => Object.freeze({ snapshots, stages: [...stages], windowId })
  })
}

module.exports = {
  MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, SHA256,
  decodeDecursioClientbound, createDecursioStagesAdapter
}
