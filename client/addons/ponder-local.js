#!/usr/bin/env node
'use strict'
const protocol = require('minecraft-protocol')
const { runSession } = require('../session')
const { decodePackedStatus } = require('../../tools/status-inventory')
const { MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, createPonderAdapter } = require('./ponder')
const { COMMAND_REGISTRY, installPonderCommands } = require('./ponder-registries')
const PROOF = 'ponder-loopback-1.0.91'
const write = (event, fields) => process.stdout.write(JSON.stringify({ event, ...fields }) + '\n')

async function main () {
  const [port, duration = '26'] = process.argv.slice(2)
  if (!/^\d+$/.test(port ?? '') || !/^\d+$/.test(duration)) throw new Error('Usage: node ponder-local.js PORT [DURATION_SECONDS]')
  const adapter = createPonderAdapter()
  const events = []
  const report = (event, details) => {
    if (event.startsWith('ponder_')) events.push(event)
    write(event, details)
  }
  await runSession({
    host: '127.0.0.1', port: Number(port), duration: Number(duration), username: 'PonderLocal',
    localTest: true, requireKeepalive: true,
    profile: { identity: PROOF, mods: [MOD_ID], channels: { [CHANNEL]: CHANNEL_VERSION }, registries: { [COMMAND_REGISTRY]: PROOF } }, report
  }, {
    protocol: {
      ...protocol,
      async ping (options) {
        const response = await protocol.ping(options)
        if (typeof response.forgeData?.d !== 'string') throw new Error('Expected packed Forge fixture status')
        return response
      }
    },
    decodePackedStatus (packed) {
      const inventory = decodePackedStatus(packed)
      const names = new Map(inventory.mods.map(mod => [mod.id, mod.version]))
      const agrees = (id, version) => names.has(id) && (names.get(id) === null || names.get(id) === version)
      if (names.size !== 4 || !agrees('minecraft', '1.20.1') || !agrees(MOD_ID, MOD_VERSION) ||
          !agrees('omniponderprobe', '0.1') || (!agrees('forge', '47.4.10') && names.get('forge') !== '')) {
        throw new Error('Expected only the pinned local Ponder fixture: ' + JSON.stringify([...names]))
      }
      return inventory
    },
    handlers: { mods: { [MOD_ID]: true }, channels: { [CHANNEL]: adapter.handler },
      registries: { [COMMAND_REGISTRY]: { version: PROOF, install: installPonderCommands } } }
  })
  const state = adapter.state()
  if (events.join() !== 'ponder_test_message,ponder_view_requested,ponder_config_updated,ponder_reloaded,ponder_view_requested' ||
      state.lastTest !== 'prueba local: café' || state.config.comfyReading !== true || state.reloadGeneration !== 1 ||
      JSON.stringify(state.view) !== JSON.stringify({ kind: 'config-submenu', mod: 'ponder', type: 'client', key: 'placementAssist' })) {
    throw new Error('Expected original channel effects in order: ' + JSON.stringify({ events, state }))
  }
  write('ponder_control_verified', { effects: events.length, generation: state.reloadGeneration })
}

main().catch(err => {
  write('failure', { stage: err.stage || 'ponder_control', code: err.code || 'CONTROL_FAILED', message: err.message })
  process.exitCode = 1
})
