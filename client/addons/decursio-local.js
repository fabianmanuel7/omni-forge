#!/usr/bin/env node
'use strict'

const { runSession } = require('../session')
const { decodePackedStatus } = require('../../tools/status-inventory')
const { MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, createDecursioStagesAdapter } = require('./decursio-stages')
const { COMMAND_REGISTRY, MENU_REGISTRY, installDecursioCommands, installDecursioMenu } = require('./decursio-registries')

const write = (event, fields) => process.stdout.write(JSON.stringify({ event, ...fields }) + '\n')
const REGISTRY_ADAPTER = 'decursio-local-0.1.1b'

async function main () {
  const [port, duration = '20', expectedStage] = process.argv.slice(2)
  if (!/^\d+$/.test(port ?? '') || !/^\d+$/.test(duration)) {
    throw new Error('Usage: node decursio-local.js PORT [DURATION_SECONDS] [EXPECT_STAGE]')
  }
  const adapter = createDecursioStagesAdapter()
  const expected = expectedStage?.toLowerCase()
  const observations = []
  const options = {
    host: '127.0.0.1', port: Number(port), duration: Number(duration), username: 'DecursioLocal',
    localTest: true, requireKeepalive: true,
    report (event, fields) {
      if (event === 'decursio_stages_synced' && expected !== undefined) observations.push(fields.stages.includes(expected))
      write(event, fields)
    },
    profile: {
      identity: 'decursio-local-control-only',
      mods: [MOD_ID],
      channels: { [CHANNEL]: CHANNEL_VERSION },
      registries: { [COMMAND_REGISTRY]: REGISTRY_ADAPTER, [MENU_REGISTRY]: REGISTRY_ADAPTER }
    }
  }
  const dependencies = {
    decodePackedStatus (packed) {
      const inventory = decodePackedStatus(packed)
      const names = new Map(inventory.mods.map(mod => [mod.id, mod.version]))
      const agrees = (name, version) => names.has(name) && (names.get(name) === null || names.get(name) === version)
      // The parent fixture checks the exact local JAR SHA-256. Forge may
      // publish an IGNORE sentinel instead of a build version.
      if (names.size !== 3 || !agrees(MOD_ID, MOD_VERSION) || !agrees('minecraft', '1.20.1') ||
          (!agrees('forge', '47.4.10') && names.get('forge') !== '')) throw new Error('Expected only the pinned Decursio mod on Forge 47.4.10; local status reported ' + JSON.stringify([...names]))
      return inventory
    },
    handlers: {
      mods: { [MOD_ID]: true },
      channels: { [CHANNEL]: adapter.handler },
      registries: {
        [COMMAND_REGISTRY]: { version: REGISTRY_ADAPTER, install: installDecursioCommands },
        [MENU_REGISTRY]: { version: REGISTRY_ADAPTER, install: installDecursioMenu }
      }
    }
  }
  // Leave generic status unconfigured; reject any non-packed status before
  // attempting an experimental profile. This runner is only a local control.
  dependencies.protocol = {
    ...require('minecraft-protocol'),
    async ping (opts) {
      const answer = await require('minecraft-protocol').ping(opts)
      if (typeof answer.forgeData?.d !== 'string') throw new Error('Expected packed Forge status in the exact control.')
      return answer
    }
  }
  await runSession(options, dependencies)
  const state = adapter.state()
  if (!state.snapshots) throw new Error('Expected Decursio stage snapshot did not arrive.')
  if (expected !== undefined) {
    const added = observations.indexOf(true)
    if (observations[0] !== false || added <= 0 || observations.indexOf(false, added + 1) < 0 || observations.at(-1)) {
      throw new Error('Expected initial absent, added and removed Decursio snapshots; observed ' + JSON.stringify(observations))
    }
  }
  write('decursio_control_verified', { snapshots: state.snapshots, stageCount: state.stages.length,
    addAndRemoveObserved: expected !== undefined })
}

main().catch(error => {
  write('failure', { stage: error.stage ?? 'decursio_control', code: error.code ?? 'CONTROL_FAILED', message: error.message })
  process.exitCode = 1
})
