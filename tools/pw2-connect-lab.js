#!/usr/bin/env node
'use strict'

// Full isolated Forge proof. No production endpoint, profilesFolder, fallback
// login, account, server-side helpers or action on other players is accepted.
const { createRequire } = require('node:module')
const { performance } = require('node:perf_hooks')
const { createConnection } = require('node:net')
const { readPort } = require('./pw2-offline-entry')
const { createLabProof } = require('./pw2-lab-proof')
const { createPassiveProfile, PW2_LIVE } = require('../client/pw2-passive-profile')
const { runSession } = require('../client/session')
const { checkStatus, buildPolicy } = require('../client/policy')
const { decodePackedStatus } = require('./status-inventory')
const { parseStatus } = require('./prehistoric-status')
const { verifyPw2CandidateInventory } = require('../client/pw2-candidate-profile')
const requireClient = createRequire(require.resolve('../client/package.json'))
const host = '127.0.0.1'
const username = 'PW2OfflineLab'
const log = (event, fields) => console.log(JSON.stringify({ event, ...fields }))

function attachMovement (client, proof) {
  let last; let timer; let closed = false
  client.once('end', () => { closed = true; clearInterval(timer) })
  client.on('position', packet => {
    clearInterval(timer)
    if (closed || packet.flags && !last) return
    const value = (k, bit) => packet[k] + ((packet.flags & bit) ? last[k] : 0)
    const pos = { x: value('x', 1), y: value('y', 2), z: value('z', 4),
      yaw: Math.fround(value('yaw', 8)), pitch: Math.fround(value('pitch', 16)) }
    if (!Object.values(pos).every(Number.isFinite)) return
    const generation = proof.snapshot().teleports
    // runSession confirms the transaction synchronously. The vanilla echo
    // and the later deliberate step are independent observations.
    queueMicrotask(() => {
      if (closed || client.socket?.destroyed || proof.snapshot().teleportConfirms !== generation) return
      client.write('position_look', { ...pos, onGround: false })
      last = pos
      const start = performance.now()
      timer = setInterval(() => {
        if (closed || client.socket?.destroyed || generation !== proof.snapshot().teleports) return clearInterval(timer)
        if (!proof.snapshot().spawnChunk || performance.now() - start < 1200) return
        // Step within the current block toward its center. No jump, mining,
        // inventory interactions, commands or recurring anti-idle movements.
        const dx = pos.x - Math.floor(pos.x) > 0.5 ? -0.0625 : 0.0625
        last = { ...pos, x: pos.x + dx }
        client.write('position', { x: last.x, y: last.y, z: last.z, onGround: true })
        clearInterval(timer)
      }, 100)
      timer.unref()
    })
  })
}

async function attempt (port, duration, index = 1, { signal } = {}) {
  const suite = createPassiveProfile()
  const { profile, handlers } = suite
  const policy = buildPolicy(profile, handlers)
  const start = performance.now()
  let received = 0; let configurations = 0; let registries = 0; let posts = 0; let proof
  let commandTree = false; let tiers = false
  let milestone = 'init'
  let last
  const counts = new Map()
  const report = (event, fields) => {
    if (event === 'forge_command_tree') commandTree = true
    if (event === 'forge_tiers_synced') tiers = true
    if (event === 'forge_registry') registries++
    if (event === 'forge_configuration') configurations++
    if (event === 'forge_post_login') posts++
    if (['preflight_ok', 'forge_mod_list', 'forge_post_login', 'join_game', 'spawned', 'keepalive_received', 'forge_command_tree'].includes(event)) {
      milestone = event
      log(event, { index, ms: Math.floor(performance.now() - start), registries, configurations, posts })
    }
  }
  try {
    const result = await runSession({
      host, port, username, expectPlayer: username, localTest: true,
      diagnosticJoin: true, ...PW2_LIVE, profile, timeout: 85, signal,
      duration, requireKeepalive: true, report
    }, {
      handlers, localPlayObservers: suite.localPlayObservers, localLoginExtensions: suite.localLoginExtensions,
      openSocket (ep) {
        if (ep.host !== host || ep.port !== port) throw new Error('Local lab endpoint only')
        return createConnection(ep)
      },
      protocol: {
        async ping (opts) {
          const status = await requireClient('minecraft-protocol/src/ping')(opts)
          const hash = verifyPw2CandidateInventory({ ...parseStatus(status), protocol: status.version.protocol, fml: status.forgeData.fmlNetworkVersion })
          // diagnosticJoin keeps earlier laboratory-only modules isolated. Here
          // require *normal* status compatibility too, before opening LOGIN.
          const preflight = checkStatus(status, policy, {}, decodePackedStatus)
          log('stock', { hash, missing: preflight.unsupportedChannels.length, index })
          return status
        },
        createClient (opts) {
          if (opts.host !== host || opts.auth !== 'offline' || opts.username !== username) throw new Error('Local lab offline profile only')
          const client = requireClient('minecraft-protocol/src/createClient')(opts)
          proof = createLabProof(client)
          attachMovement(client, proof)
          client.on('packet', (p, meta) => {
            if (meta?.state !== 'play') return
            received++
            last = { packet: meta.name }
            if (meta.name === 'custom_payload') {
              last = { packet: meta.name, channel: p.channel, bytes: p.data?.length, id: p.data?.[0] }
              const key = p.channel + '#' + p.data?.[0]
              counts.set(key, (counts.get(key) ?? 0) + 1)
            }
          })
          return client
        }
      }
    })
    if (result.forcedTcpClose || !result.forge || result.player !== username || !result.keepalives) throw new Error('Invalid close or session receipt')
    if (!commandTree || !tiers || registries !== 28 || configurations !== 36 || posts !== 5) {
      throw new Error('Incomplete PW2 9.3.0 synchronization')
    }
    const verified = proof.assertComplete(duration)
    const receipt = { index, registries, configurations, posts, received, ...verified, maxRssKiB: result.maxRssKiB, heapBytes: result.heapBytes, observed: Object.fromEntries(counts) }
    log('complete', receipt)
    return receipt
  } catch (err) {
    log('failure', { index, milestone, received, last, registries, configurations, posts, proof: proof?.snapshot(), stage: err.stage,
      code: err.code, reason: err.message.slice(0, 450), maxRssKiB: process.resourceUsage().maxRSS })
    throw err
  } finally { suite.close() }
}

async function main (args) {
  const port = readPort(args[0])
  const duration = Number(args[1] ?? '120')
  if (args.length < 1 || args.length > 2 || !Number.isInteger(duration) || duration < 1 || duration > 900) {
    throw new Error('Specify a loopback port and optionally a 1–900 second duration')
  }
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    const receipt = await attempt(port, duration, 1, { signal: controller.signal })
    log('verified', { duration, elapsedMs: receipt.elapsedMs, maxRssKiB: receipt.maxRssKiB })
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(String(e.message).slice(0, 300)); process.exitCode = 1 })
module.exports = { attachMovement, attempt }
