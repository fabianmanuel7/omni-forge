'use strict'

const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, rmSync, statSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')
const { readPort, writeLabAllowlist } = require('./pw2-offline-entry')

test('offline copy only accepts a loopback port, not a hostname or common malformed endpoints', () => {
  assert.equal(readPort('25765'), 25765)
  for (const value of ['example.com', '127.0.0.1:25765', '1023', '65536', '1e4', undefined]) {
    assert.throws(() => readPort(value), /loopback test port/)
  }
})

test('offline allowlist has one synthetic Minecraft offline UUID and never clobbers an existing list', t => {
  const dir = mkdtempSync(join(tmpdir(), 'pw2-offline-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const p = join(dir, 'whitelist.json')
  writeLabAllowlist(p)
  assert.throws(() => writeLabAllowlist(p), { code: 'EEXIST' })
  assert.equal(statSync(p).mode & 0o777, 0o600)
  assert.deepEqual(JSON.parse(readFileSync(p, 'utf8')), [{
    name: 'PW2OfflineLab',
    uuid: '36e9b4d7-0831-394b-97dd-8ebd6677b77d'
  }])
})

test('offline diagnostic requires pinned stock and cannot run with the online gate', () => {
  const harness = join(__dirname, 'real-prehistoric-world-2.sh')
  for (const env of [
    { OMNI_PW2_JOIN_READINESS: '0', OMNI_PW2_CLIENT_GATE: '0' },
    { OMNI_PW2_JOIN_READINESS: '1', OMNI_PW2_CLIENT_GATE: '1' }
  ]) {
    const safe = spawnSync('bash', [harness, '.', process.execPath, __filename, '.'], {
      encoding: 'utf8', env: { ...process.env, ...env, OMNI_PW2_OFFLINE_DIAGNOSTIC: '1' }
    })
    assert.equal(safe.status, 1)
    assert.match(safe.stderr, /requires exact stock readiness and no online client-gate mode/)
  }
})
