'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { buildPolicy } = require('../policy')
const { CHANNEL, VERSION, createFossilXCreateChannel } = require('./pack-fossilxcreate')

test('audited version accepts no app frames and requires deliberate policy installation', () => {
  const handler = createFossilXCreateChannel()
  assert.equal(handler.version, VERSION)
  assert.equal(buildPolicy().channels.has(CHANNEL), false)
  const policy = buildPolicy({ channels: { [CHANNEL]: VERSION } }, { channels: { [CHANNEL]: handler } })
  assert.equal(policy.channels.get(CHANNEL), handler)
  assert.throws(() => buildPolicy({ channels: { [CHANNEL]: '2' } }, { channels: { [CHANNEL]: handler } }), /No local implementation/)
  for (const bytes of [Buffer.alloc(0), Buffer.from([0]), Buffer.from([255, 42])]) {
    assert.throws(() => handler.play(bytes, { write: () => assert.fail('must never send') }), /Unexpected payload/)
  }
  assert.throws(() => handler.play(undefined), /Invalid payload|Invalid Fossil/)
})

test('actual Forge registration trace has no message IDs, types, login generators or response entries', () => {
  const path = process.env.OMNI_FOSSILXCREATE_GOLDEN ?? join(__dirname, 'pack-fossilxcreate-golden.txt')
  assert.equal(readFileSync(path, 'utf8').trim(),
    'OMNI_FOSSILXCREATE fossilxcreate:fossilxcreate 1 indices=0 types=0 login=0 responses=0 counter=0 client=true/false/false server=true/false/false')
})
