'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { CHANNEL, VERSION, UI_ONLY_CHANNELS, decodeArtOfForgingParticle, createArtOfForgingObserver } = require('./pack-optional-compass-network')

const a = Buffer.from('00c02880000000000040502000000000003ff4000000000000', 'hex')
const b = Buffer.from('014031800000000000c0020000000000004042e00000000000', 'hex')
const life = { discriminator: 0, effect: 'life_steal', x: -12.25, y: 64.5, z: 1.25 }
const soul = { discriminator: 1, effect: 'soul_charged', x: 17.5, y: -2.25, z: 37.75 }

test('decodes the two exact Art of Forging Java particle records without replies', () => {
  assert.equal(CHANNEL, 'art_of_forging:aof_packets')
  assert.equal(VERSION, '1.0')
  assert.deepEqual(UI_ONLY_CHANNELS, ['explorerscompass:explorerscompass', 'naturescompass:naturescompass'])
  assert.deepEqual(decodeArtOfForgingParticle(a), life)
  assert.deepEqual(decodeArtOfForgingParticle(b), soul)
  const observer = createArtOfForgingObserver()
  const client = { write () { assert.fail('No packet reply is supported') } }
  const events = []
  observer.handler.play(a, client, (...v) => events.push(v))
  observer.handler.play(b, client, (...v) => events.push(v))
  assert.deepEqual(observer.state(), { last: soul, observed: 2 })
  assert.deepEqual(events[0], ['art_of_forging_particle', { ...life, observed: 1 }])
})

test('refuses wrong discriminator, oversized/truncated length, and nonfinite coordinates', () => {
  assert.throws(() => decodeArtOfForgingParticle(Buffer.from([2])), /Unknown/)
  assert.throws(() => decodeArtOfForgingParticle(a.subarray(0, 24)), /Unexpected end/)
  assert.throws(() => decodeArtOfForgingParticle(Buffer.concat([a, Buffer.alloc(1)])), /trailing/)
  assert.throws(() => decodeArtOfForgingParticle(Buffer.concat([Buffer.from('007ff0000000000000', 'hex'), a.subarray(9)])), /Non-finite/)
})
