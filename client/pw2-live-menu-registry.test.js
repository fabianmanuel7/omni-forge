'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { installPw2LiveMenuTypes: install } = require('./pw2-live-small-registries')
const { verifyPw2NativeMenuTypes } = require('./pw2-menu-types')
const proof = require('../evidence/fixtures/pw2-small-registry-name-sets.json')['minecraft:menu']
const fixture = readFileSync(join(__dirname, '../evidence/fixtures/pw2-menu-names.txt'), 'ascii')
const names = fixture.trimEnd().split('\n')
const snapshot = (entries, fields = {}) => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [], ...fields })

test('pinned menu names accept new, sparse IDs on reconnect, with no detached screen authority', () => {
  assert.equal(createHash('sha256').update(fixture, 'ascii').digest('hex'), proof.namesSha256)
  assert.equal(names.length, 257)
  const old = install(snapshot(names.map((name, id) => [name, id])))
  const current = snapshot(names.map((name, n) => [name, 0x7fffffff - n]).reverse())
  const fresh = install(current)
  current.entries.clear()
  assert.equal(fresh.count, names.length)
  assert.ok(Object.isFrozen(fresh))
  for (const [n, name] of names.entries()) {
    assert.deepEqual(fresh.getByName(name), { id: 0x7fffffff - n, name })
    assert.ok(Object.isFrozen(fresh.getByName(name)))
    assert.equal(fresh.getById(0x7fffffff - n), fresh.getByName(name))
    assert.equal(fresh.getById(n), undefined)
    assert.deepEqual(old.getById(n), { id: n, name })
  }
  assert.throws(() => verifyPw2NativeMenuTypes(null, null, fresh), /Expected installed PW2 menu type view/)
})

test('menu identities reject substitute names, aliases, overrides, blocked IDs and duplicate or invalid IDs', () => {
  const rows = names.map((name, id) => [name, id])
  assert.throws(() => install(snapshot(rows.slice(1))), /snapshot or remappings/)
  assert.throws(() => install(snapshot([['test:unknown', 0], ...rows.slice(1)])), /name set/)
  for (const invalid of [1, -1, 0x80000000, NaN, 0.5, '1']) {
    assert.throws(() => install(snapshot([[names[0], invalid], ...rows.slice(1)])), /duplicate\/invalid numeric ID/)
  }
  for (const fields of [{ aliases: new Map([['test:old', names[1]]]) }, { overrides: new Map([[names[0], 'owner']]) }, { blocked: [0] }]) {
    assert.throws(() => install(snapshot(rows, fields)), /snapshot or remappings/)
  }
})
