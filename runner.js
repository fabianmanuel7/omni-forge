#!/usr/bin/env node
'use strict'

// Supervisor for the passive OmniForge guest session on mundoconfirmacion.
// It never touches uptime-bot (mundofabian): separate process and unit.
const { spawn } = require('node:child_process')
const { createRequire } = require('node:module')
const { join } = require('node:path')

const clientRequire = createRequire(join(__dirname, 'client', 'package.json'))
const { ping } = clientRequire('minecraft-protocol')

const HOST = process.env.OMNI_HOST || 'mundoconfirmacion.play.hosting'
const PORT = Number(process.env.OMNI_PORT || 25565)
const DURATION = Number(process.env.OMNI_DURATION || 900)
const RETRY_OFFLINE_MS = Number(process.env.OMNI_OFFLINE_MS || 30000)
const RETRY_FAIL_MS = Number(process.env.OMNI_FAIL_MS || 15000)
const RETRY_OK_MS = Number(process.env.OMNI_OK_MS || 15000)
const PROBE = join(__dirname, 'tools', 'probe-live-guest.js')

const log = (...args) => console.log(new Date().toISOString(), '[omni]', ...args)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

let child = null
let stopping = false

process.on('SIGTERM', () => { stopping = true; if (child) child.kill('SIGTERM'); process.exitCode = 0 })
process.on('SIGINT', () => { stopping = true; if (child) child.kill('SIGTERM'); process.exitCode = 0 })

async function serverReady () {
  try {
    const status = await ping({ host: HOST, port: PORT, version: '1.20.1', closeTimeout: 8000, noPongTimeout: 1500 })
    const protocol = status?.version?.protocol
    if (protocol !== 763) {
      log('servidor no disponible, protocolo', protocol)
      return false
    }
    return true
  } catch (err) {
    log('ping fallido:', err.message)
    return false
  }
}

function runSession () {
  return new Promise(resolve => {
    const args = [PROBE, HOST, String(PORT), '--mixed-recipes', '--duration', String(DURATION)]
    log('sesión nueva, duración', DURATION, 's')
    child = spawn(process.execPath, args, { cwd: __dirname, stdio: ['ignore', 'pipe', 'pipe'] })
    let joined = false
    const handle = data => {
      for (const line of data.toString().split(/\r?\n/)) {
        if (!line.trim()) continue
        if (line.includes('"event":"join_game"') || line.includes('"event":"spawned"') ||
            line.includes('"event":"failure"') || line.includes('"event":"session_verified"')) {
          log(line)
        }
        if (line.includes('"event":"spawned"')) joined = true
      }
    }
    child.stdout.on('data', handle)
    child.stderr.on('data', handle)
    child.once('exit', code => {
      child = null
      if (stopping) { resolve(0); return }
      log('sesión terminada, código', code, joined ? '(había entrado)' : '(no entró)')
      resolve(code)
    })
  })
}

async function main () {
  log('supervisor iniciado para', HOST + ':' + PORT)
  while (!stopping) {
    if (!await serverReady()) { await sleep(RETRY_OFFLINE_MS); continue }
    const code = await runSession()
    if (stopping) break
    await sleep(code === 0 ? RETRY_OK_MS : RETRY_FAIL_MS)
  }
  log('supervisor detenido')
}

main().catch(err => {
  log('error fatal:', err && err.stack ? err.stack : String(err))
  process.exitCode = 1
})
