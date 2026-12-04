'use strict'
const assert = require('node:assert/strict')
const { runSession } = require('../client/session')
const { makeStageProfile } = require('../client/addons/stages-combined')
const { decodePackedStatus } = require('./status-inventory')
const port = Number(process.argv[2] ?? 25579)
const stage = 'omni_fixture'
async function main () {
  const { profile, handlers } = makeStageProfile()
  const samples = { decursio_stages_synced: [], gamestages_synced: [] }
  await runSession({
    host: '127.0.0.1', port, localTest: true, username: 'OmniCombined', requireKeepalive: true,
    duration: 34, profile,
    report (event, fields) {
      if (Object.hasOwn(samples, event)) samples[event].push(fields.stages.includes(stage))
      console.log(JSON.stringify({ event, ...fields }))
    }
  }, {
    handlers,
    decodePackedStatus (packed) {
      const status = decodePackedStatus(packed)
      const ids = new Map(status.mods.map(x => [x.id, x.version]))
      assert.deepEqual([...ids.keys()].sort(), ['bookshelf', 'decursio_stages', 'forge', 'gamestages', 'minecraft'])
      return status
    }
  })
  for (const states of Object.values(samples)) assert.deepEqual(states, [false, true, false])
  console.log(JSON.stringify({ event: 'combined_stages_verified', samples }))
}
main().catch(err => {
  console.log(JSON.stringify({ event: 'failure', stage: err.stage, code: err.code, message: err.message }))
  process.exitCode = 1
})
