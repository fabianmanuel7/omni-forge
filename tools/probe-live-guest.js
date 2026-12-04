#!/usr/bin/env node
'use strict'

// Patched probe: same exact-pack profile as probe-exact-pack.js, but aimed at
// a real host where OmniFabianForge authorizes the guest name without a
// Mojang session. Usage: node probe-live-guest.js HOST PORT [--mixed-recipes]

const { createRequire } = require('node:module')
const clientRequire = createRequire(require.resolve('../client/package.json'))
const mc = clientRequire('minecraft-protocol')
const { runSession } = require('../client/session')
const { CORE } = require('../client/policy')
const { makeProfile, verifyPackInventory } = require('./probe-exact-pack')
const { decodePackedStatus } = require('./status-inventory')

const out = (event, fields) => console.log(JSON.stringify({ event, ...fields }))

async function main () {
  const args = process.argv.slice(2)
  const host = args.shift()
  const port = Number(args.shift())
  const modes = new Set(args)
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Usage: probe-live-guest.js HOST PORT [--mixed-recipes] [--duration SECONDS]')
  }
  let duration = 60
  const durIndex = args.indexOf('--duration')
  if (durIndex !== -1) duration = Number(args[durIndex + 1]) || 60
  const mixed = modes.has('--mixed-recipes')

  const { profile, handlers, decursio, gamestages, recipeObserver,
    localPlayObservers, localLoginExtensions, localTierOrderDecoder } = makeProfile(mixed)

  const result = await runSession({
    host, port, guestAuth: true, username: 'omnifabian',
    timeout: 90, duration, requireKeepalive: true, profile, report: out
  }, {
    handlers, localPlayObservers, localLoginExtensions, localTierOrderDecoder,
    protocol: {
      ...mc,
      async ping (opts) {
        const got = await mc.ping(opts)
        out('live_status', {
          protocol: got?.version?.protocol,
          fmlNetworkVersion: got?.forgeData?.fmlNetworkVersion,
          packed: typeof got?.forgeData?.d === 'string',
          mods: Array.isArray(got?.forgeData?.mods) ? got.forgeData.mods.length : null,
          channels: Array.isArray(got?.forgeData?.channels) ? got.forgeData.channels.length : null
        })
        return got
      }
    },
    decodePackedStatus (packed) {
      const inventory = decodePackedStatus(packed)
      const provided = { ...CORE, ...profile.channels }
      const required = inventory.channels.filter(x => x.required === false)
      const covered = required.filter(x => provided[x.name] === x.version).map(x => x.name).sort()
      out('exact_pack_inventory', {
        modCount: inventory.mods.length,
        channels: inventory.channels.length,
        required: required.length,
        covered,
        missing: required.filter(x => provided[x.name] !== x.version)
          .map(({ name, version }) => name + '@' + version).sort()
      })
      try {
        verifyPackInventory(inventory)
        out('pack_version_check', { ok: true })
      } catch (err) {
        out('pack_version_check', { ok: false, message: err.message })
      }
      return inventory
    }
  })

  out('live_session_result', {
    player: result.player,
    keepalives: result.teleports >= 0 ? result.keepalives : null,
    teleports: result.teleports,
    elapsedMs: result.elapsedMs,
    maxRssKiB: result.maxRssKiB
  })
  if (decursio.state().snapshots && gamestages.state().snapshots && recipeObserver?.state().updates) {
    out('pack_content_observed', { stages: true, recipes: recipeObserver.state().updates })
  }
}

if (require.main === module) main().catch(error => {
  out('failure', {
    stage: error.stage ?? 'live_probe',
    code: error.code ?? 'LIVE_PROBE_FAILED',
    message: error.message,
    maxRssKiB: process.resourceUsage().maxRSS
  })
  process.exitCode = 1
})

module.exports = { main }
