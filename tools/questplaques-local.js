'use strict'
const assert = require('node:assert/strict')
const { runSession } = require('../client/session')
const { MOD_ID, MOD_VERSION, CHANNEL, VERSION, SOUND_REGISTRY, installPlaqueSounds, createQuestPlaquesAdapter } = require('../client/addons/questplaques')
const { decodePackedStatus } = require('./status-inventory')
const port = Number(process.argv[2] ?? 25577)
const write = (event, fields) => console.log(JSON.stringify({ event, ...fields }))
async function main () {
  const quest = createQuestPlaquesAdapter()
  const events = []
  await runSession({
    host: '127.0.0.1', port, username: 'QuestWireFixture', localTest: true, duration: 22, requireKeepalive: true,
    profile: { identity: 'questplaques-loopback', mods: [MOD_ID], channels: { [CHANNEL]: VERSION },
      registries: { [SOUND_REGISTRY]: 'plaques-1.0' } },
    report (event, fields) {
      if (event === 'quest_completion_notification') events.push([fields.source, fields.questId])
      write(event, fields)
    }
  }, {
    handlers: { mods: { [MOD_ID]: true }, channels: { [CHANNEL]: quest.handler },
      registries: { [SOUND_REGISTRY]: { version: 'plaques-1.0', install: installPlaqueSounds } } },
    decodePackedStatus (packed) {
      const result = decodePackedStatus(packed)
      const mods = new Map(result.mods.map(x => [x.id, x.version]))
      for (const id of ['minecraft', 'forge', 'iceberg', 'advancementplaques', 'omni_quest_wire_fixture']) {
        if (!mods.has(id)) throw new Error('Expected QuestPlaques local fixture with ' + id)
      }
      if (mods.size !== 6 || ![null, 'ANY', MOD_VERSION].includes(mods.get(MOD_ID))) throw new Error('Unexpected pack or QuestPlaques version')
      return result
    }
  })
  assert.deepEqual(events, [['ftb_quests', '918993727641223111'], ['custom_quests', '-9223372036854775808']])
  write('questplaques_fixture_verified', { events: events.length })
}
main().catch(err => { write('failure', { stage: err.stage, code: err.code, message: err.message }); process.exitCode = 1 })
