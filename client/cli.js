#!/usr/bin/env node
'use strict'

const { parseArgs } = require('node:util')
const fs = require('node:fs')
const { runSession } = require('./session')
const { ClientFailure } = require('./policy')
const usage = 'node cli.js --host HOST [--port PORT] --username ACCOUNT [--expect-player NAME] [--profile PATH] [--duration SECONDS] [--timeout SECONDS] [--require-keepalive] [--ram-metrics] [--local-test [--vanilla]]'
const metricStages = new Set(['config', 'preflight', 'authentication', 'login', 'forge_login', 'forge_play', 'play'])

const report = (event, fields = {}) => process.stdout.write(JSON.stringify({ event, ...fields }) + '\n')
const signal = new AbortController()
process.once('SIGINT', () => signal.abort())
process.once('SIGTERM', () => signal.abort())

function parse (args) {
  const { values: v } = parseArgs({ args, options: {
    host: { type: 'string' },
    port: { type: 'string' },
    username: { type: 'string' },
    'local-test': { type: 'boolean' },
    vanilla: { type: 'boolean' },
    profile: { type: 'string' },
    duration: { type: 'string' },
    timeout: { type: 'string' },
    'expect-player': { type: 'string' },
    'require-keepalive': { type: 'boolean' },
    'profiles-directory': { type: 'string' },
    'ram-metrics': { type: 'boolean' },
    help: { type: 'boolean' }
  } })
  return v
}

function sessionOptions (v) {
  const config = {
    username: v.username, localTest: v['local-test'], vanilla: v.vanilla,
    expectPlayer: v['expect-player'], requireKeepalive: v['require-keepalive'],
    profilesFolder: v['profiles-directory'], report, signal: signal.signal,
    onDeviceCode (code) {
      if (!process.stderr.isTTY) throw new ClientFailure('authentication', 'INTERACTIVE_AUTH_REQUIRED', 'Complete the first Microsoft sign-in in an interactive terminal.')
      process.stderr.write('Microsoft sign-in: ' + code.verification_uri + ' code ' + code.user_code + '\n')
    }
  }
  if (v.host !== undefined) config.host = v.host
  for (const name of ['port', 'duration', 'timeout']) {
    if (v[name] !== undefined) config[name] = /^\d+$/.test(v[name]) ? Number(v[name]) : NaN
  }
  if (v.profile) {
    const bytes = fs.statSync(v.profile).size
    if (bytes > 65536) throw new ClientFailure('config', 'PROFILE_TOO_LARGE', 'Profile exceeds 64 KiB.')
    config.profile = JSON.parse(fs.readFileSync(v.profile, 'utf8'))
  }
  return config
}

async function main () {
  let measure = false
  let stage = 'config'
  let status = 'failure'
  try {
    const values = parse(process.argv.slice(2))
    if (values.help) { process.stdout.write(usage + '\n'); return }
    measure = values['ram-metrics'] === true
    await runSession(sessionOptions(values))
    stage = 'play'
    status = 'success'
  } catch (err) {
    stage = metricStages.has(err.stage) ? err.stage : 'config'
    report('failure', { stage: err.stage || 'config', code: err.code || 'UNEXPECTED_ERROR', message: err.message })
    process.exitCode = 1
  } finally {
    if (measure) {
      // Whole-process high-water mark, including startup and cleanup. rss()
      // avoids collecting V8 heap statistics and neither method polls.
      const rssBytes = process.memoryUsage.rss()
      report('ram_metrics', { stage, status, rssBytes, maxRssKiB: process.resourceUsage().maxRSS })
    }
  }
}

main()
