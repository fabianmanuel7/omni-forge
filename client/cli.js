#!/usr/bin/env node
'use strict'

const { parseArgs } = require('node:util')
const fs = require('node:fs')
const { runSession } = require('./session')
const { ClientFailure } = require('./policy')
const usage = 'node cli.js --host HOST --port PORT --username ACCOUNT [--expect-player NAME] [--profile PATH] [--duration SECONDS] [--timeout SECONDS] [--require-keepalive] [--local-test [--vanilla]]'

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
    help: { type: 'boolean' }
  } })
  if (v.help) return null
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
  const options = parse(process.argv.slice(2))
  if (!options) { process.stdout.write(usage + '\n'); return }
  await runSession(options)
}

main().catch(err => {
  report('failure', { stage: err.stage || 'config', code: err.code || 'UNEXPECTED_ERROR', message: err.message })
  process.exitCode = 1
})
