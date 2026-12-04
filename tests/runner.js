'use strict'

const { spawn } = require('node:child_process')
const { dirname, resolve } = require('node:path')
const path = resolve(__dirname, '../client/cli.js')

function runCli (args, { timeoutMs = 15_000, cliPath = path, env = process.env } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: dirname(cliPath),
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', value => { stdout += value })
    child.stderr.on('data', value => { stderr += value })
    child.once('error', reject)
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      const events = (stdout + '\n' + stderr).split(/\r?\n/).flatMap(line => {
        try {
          const value = JSON.parse(line)
          return typeof value?.event === 'string' ? [value] : []
        } catch { return [] }
      })
      resolvePromise({ code, signal, stdout, stderr, events, timedOut })
    })
  })
}

function fixtureArgs (fixture, extra = []) {
  return ['--host', fixture.host, '--port', String(fixture.port), '--username', 'FixtureBot', '--local-test', '--duration', '2', ...extra]
}

module.exports = { runCli, fixtureArgs }
