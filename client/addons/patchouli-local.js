#!/usr/bin/env node
'use strict'

const protocol = require('minecraft-protocol')
const { runSession } = require('../session')
const { decodePackedStatus } = require('../../tools/status-inventory')
const { MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, createPatchouliAdapter } = require('./patchouli')
const { ITEM_REGISTRY, SOUND_REGISTRY, RECIPES_REGISTRY, SHAPED, SHAPELESS,
  installPatchouliItems, installPatchouliSounds, installPatchouliRecipes } = require('./patchouli-registries')
const write = (event, fields) => process.stdout.write(JSON.stringify({ event, ...fields }) + '\n')

async function main () {
  const [port, duration = '27'] = process.argv.slice(2)
  if (!/^\d+$/.test(port ?? '') || !/^\d+$/.test(duration)) {
    throw new Error('Usage: node patchouli-local.js PORT [DURATION_SECONDS]')
  }
  const type = 'patchouli-loopback-85'
  const book = 'patchouli:omni_fixture'
  const adapter = createPatchouliAdapter()
  const recipeEvents = new Set()
  const order = []
  await runSession({
    host: '127.0.0.1', port: Number(port), duration: Number(duration), username: 'PatchouliLocal',
    localTest: true, requireKeepalive: true,
    profile: { identity: type, mods: [MOD_ID], channels: { [CHANNEL]: CHANNEL_VERSION },
      registries: { [ITEM_REGISTRY]: type, [SOUND_REGISTRY]: type, [RECIPES_REGISTRY]: type } },
    report (event, fields) {
      if (event === 'patchouli_book_opened' && fields.book === book) {
        if (fields.entry === null && fields.page === 0) order.push('index')
        if (fields.entry === 'patchouli:fixtures/entry' && fields.page === 2) order.push('entry')
      } else if (event === 'patchouli_reloaded') order.push('reload')
      write(event, fields)
    }
  }, {
    protocol: {
      ...protocol,
      async ping (options) {
        const response = await protocol.ping(options)
        if (typeof response.forgeData?.d !== 'string') throw new Error('Expected packed Forge fixture status')
        return response
      },
      createClient (options) {
        const client = protocol.createClient(options)
        client.on('declare_recipes', packet => {
          for (const row of packet.recipes) {
            if (row.type === SHAPED && row.recipeId === 'omni:patchouli_shaped' && row.data.width === 1 &&
                row.data.height === 1 && row.data.result.present) recipeEvents.add(row.recipeId)
            if (row.type === SHAPELESS && row.recipeId === 'omni:patchouli_shapeless' &&
                row.data.ingredients.length === 1 && row.data.result.present) recipeEvents.add(row.recipeId)
          }
        })
        return client
      }
    },
    decodePackedStatus (packed) {
      const inventory = decodePackedStatus(packed)
      const names = new Map(inventory.mods.map(mod => [mod.id, mod.version]))
      const agrees = (id, version) => names.has(id) && (names.get(id) === null || names.get(id) === version)
      if (names.size !== 4 || !agrees('minecraft', '1.20.1') || !agrees(MOD_ID, MOD_VERSION) ||
          !agrees('omnipatchouliprobe', '0.1') || (!agrees('forge', '47.4.10') && names.get('forge') !== '')) {
        throw new Error('Expected only the pinned local Patchouli fixture: ' + JSON.stringify([...names]))
      }
      return inventory
    },
    handlers: {
      mods: { [MOD_ID]: true },
      channels: { [CHANNEL]: adapter.handler },
      registries: {
        [ITEM_REGISTRY]: { version: type, install: installPatchouliItems },
        [SOUND_REGISTRY]: { version: type, install: installPatchouliSounds },
        [RECIPES_REGISTRY]: { version: type, install: installPatchouliRecipes }
      }
    }
  })
  if (order.join() !== 'index,reload,entry' || recipeEvents.size !== 2 || adapter.state().view?.generation !== 1) {
    throw new Error('Expected actual Patchouli index/reload/entry and both recipe packets. Received ' +
      JSON.stringify({ order, recipes: [...recipeEvents] }))
  }
  write('patchouli_control_verified', { order, recipes: recipeEvents.size })
}

main().catch(err => {
  write('failure', { stage: err.stage || 'patchouli_control', code: err.code || 'CONTROL_FAILED', message: err.message })
  process.exitCode = 1
})
