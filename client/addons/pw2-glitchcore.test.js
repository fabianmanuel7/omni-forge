'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { str, integer } = require('../codecs')
const { MAX_CONFIG_BYTES, decodeGlitchCoreConfig, glitchCoreObserver } = require('./pw2-glitchcore')
const vectors = readFileSync(join(__dirname, 'pw2-glitchcore-writers.hex'), 'utf8').trim().split('\n')
  .map(line => Buffer.from(line, 'hex'))
const packet = (name, data) => Buffer.concat([Buffer.from([1]), str(name), integer(data.length), data])
const fertility = 'sereneseasons/fertility.toml'
const sample = Buffer.from('[general]\nseasonal_crops = true\n')

function expected (config, text) {
  const data = Buffer.from(text)
  return { config, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }
}

test('exact PW2 Java writer yields UTF-8 TOML and a multi-byte length', () => {
  assert.equal(vectors.length, 3)
  const text = '# Estación 🦖\n[time_settings]\nday_duration = 24000\n# VarInt threshold: ' + 'x'.repeat(96) + '\n'
  assert.ok(Buffer.byteLength(text) > 127)
  assert.deepEqual(decodeGlitchCoreConfig(vectors[0]), expected('seasons', text))
  assert.deepEqual(decodeGlitchCoreConfig(vectors[1]), expected('fertility', sample))
  assert.deepEqual(decodeGlitchCoreConfig(vectors[2]), expected('fertility', '[general]\nseasonal_crops = false\n'))
})

test('wrong message ID, unknown config, invalid encoding and partial data fail closed', () => {
  assert.throws(() => decodeGlitchCoreConfig(Buffer.concat([Buffer.from([0]), vectors[1].subarray(1)])), /discriminator/)
  for (const name of ['../sereneseasons/fertility.toml', 'unknown/other.toml', '\uFEFF' + fertility]) {
    assert.throws(() => decodeGlitchCoreConfig(packet(name, sample)), /identifier/)
  }
  assert.throws(() => decodeGlitchCoreConfig(packet(fertility, Buffer.from([0xc3, 0x28]))), /UTF-8/i)
  assert.throws(() => decodeGlitchCoreConfig(packet(fertility, Buffer.from([0]))), /config text/)
  assert.throws(() => decodeGlitchCoreConfig(vectors[1].subarray(0, -1)), /end of packet/)
  assert.throws(() => decodeGlitchCoreConfig(Buffer.concat([vectors[1], Buffer.from([0])])), /trailing/)
  assert.throws(() => decodeGlitchCoreConfig(Buffer.concat([
    Buffer.from([1]), str(fertility), integer(MAX_CONFIG_BYTES + 1)
  ])), /VarInt/)
})

test('observer emits only fixed metadata and no reply, retaining no supplied text', () => {
  const client = { write () { assert.fail('GlitchCore observer must not send packets') } }
  const events = []
  assert.equal(glitchCoreObserver.play(vectors[1], client, (...event) => events.push(event)), undefined)
  assert.deepEqual(events, [['pw2_glitchcore_config_observed', expected('fertility', sample)]])
})
