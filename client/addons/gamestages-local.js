#!/usr/bin/env node
'use strict'

const protocol = require('minecraft-protocol')
const { runSession } = require('../session')
const { decodePackedStatus } = require('../../tools/status-inventory')
const { MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, createGameStagesAdapter } = require('./gamestages')
const { COMMAND_REGISTRY, RECIPES_REGISTRY, installGameStagesCommands, installBookshelfRecipes } = require('./gamestages-registries')

const write = (event, fields) => process.stdout.write(JSON.stringify({ event, ...fields }) + '\n')
const ROLE = 'gamestages-local-15.0.2'
async function main () {
  const [port, duration = '25', expectedStage, recipesFlag] = process.argv.slice(2)
  if (!/^\d+$/.test(port ?? '') || !/^\d+$/.test(duration) ||
      (recipesFlag !== undefined && recipesFlag !== '--require-fixture-recipes')) {
    throw new Error('Usage: node gamestages-local.js PORT [DURATION_SECONDS] [EXPECT_STAGE] [--require-fixture-recipes]')
  }
  const adapter = createGameStagesAdapter()
  const expected = expectedStage?.toLowerCase()
  const observations = []
  const recipeIds = new Set()
  const opts = {
    host: '127.0.0.1', port: Number(port), duration: Number(duration), username: 'GameStagesLocal',
    localTest: true, requireKeepalive: true,
    profile: { identity: ROLE, mods: [MOD_ID, 'bookshelf'], channels: { [CHANNEL]: CHANNEL_VERSION },
      registries: { [COMMAND_REGISTRY]: ROLE, [RECIPES_REGISTRY]: ROLE } },
    report (event, fields) {
      if (expected !== undefined && event === 'gamestages_synced') observations.push(fields.stages.includes(expected))
      write(event, fields)
    }
  }
  await runSession(opts, {
    protocol: {
      ...protocol,
      createClient (options) {
        const client = protocol.createClient(options)
        client.on('declare_recipes', packet => {
          for (const entry of packet.recipes) {
            if (entry.type === 'bookshelf:shaped_durability' && entry.recipeId === 'omni:probe_shaped' &&
                entry.data.width === 1 && entry.data.height === 1 && entry.data.damage === 137) recipeIds.add(entry.recipeId)
            if (entry.type === 'bookshelf:shapeless_durability' && entry.recipeId === 'omni:probe_shapeless' &&
                entry.data.ingredients.length === 1 && entry.data.damage === 257) recipeIds.add(entry.recipeId)
          }
        })
        return client
      },
      async ping (options) {
        const response = await protocol.ping(options)
        if (typeof response.forgeData?.d !== 'string') throw new Error('Expected packed Forge status in the local fixture')
        return response
      }
    },
    decodePackedStatus (packed) {
      const result = decodePackedStatus(packed)
      const names = new Map(result.mods.map(mod => [mod.id, mod.version]))
      const correct = (id, version) => names.has(id) && (names.get(id) === null || names.get(id) === version)
      if (names.size !== 4 || !correct('minecraft', '1.20.1') || !correct(MOD_ID, MOD_VERSION) ||
          (!correct('bookshelf', '20.2.15') && names.get('bookshelf') !== '') ||
          (!correct('forge', '47.4.10') && names.get('forge') !== '')) {
        throw new Error('Expected only the pinned Bookshelf and GameStages fixture: ' + JSON.stringify([...names]))
      }
      return result
    },
    handlers: {
      mods: { [MOD_ID]: true, bookshelf: true },
      channels: { [CHANNEL]: adapter.handler },
      registries: {
        [COMMAND_REGISTRY]: { version: ROLE, install: installGameStagesCommands },
        [RECIPES_REGISTRY]: { version: ROLE, install: installBookshelfRecipes }
      }
    }
  })
  const { stages, snapshots } = adapter.state()
  if (!snapshots) throw new Error('No stage synchronization received from real GameStages')
  if (expected !== undefined) {
    const added = observations.indexOf(true)
    if (observations[0] !== false || added <= 0 || observations.indexOf(false, added + 1) < 0 || observations.at(-1)) {
      throw new Error('Expected absent, added and removed snapshots; observed ' + JSON.stringify(observations))
    }
  }
  if (recipesFlag && recipeIds.size !== 2) throw new Error('Both exact Bookshelf fixture recipes did not decode.')
  write('gamestages_control_verified', { snapshots, stageCount: stages.length,
    addAndRemoveObserved: expected !== undefined, booksFixtureRecipes: recipeIds.size })
}

main().catch(err => {
  write('failure', { stage: err.stage || 'gamestages_control', code: err.code || 'CONTROL_FAILED', message: err.message })
  process.exitCode = 1
})
