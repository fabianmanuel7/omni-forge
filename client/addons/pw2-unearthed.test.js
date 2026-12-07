'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { CHANNEL, VERSION, MAX_PACKET_BYTES, decodeUnearthedSync, unearthedObserver } = require('./pw2-unearthed')
const { buildPolicy } = require('../policy')

// Exact output from the disposable Java 17 server-start writer probe.
const goldenHex = {
  mapFalse: '04000000000a000001000d477265656e466c616d655661720000',
  mapTrue: '04000000000a000001000d477265656e466c616d655661720100',
  world: '04000000010a000000',
  playerDefault: '050a000001000a656767737061776e6572010100037369740000',
  playerAlternate: '050a000001000a656767737061776e6572000100037369740100'
}
const frame = key => Buffer.from(goldenHex[key], 'hex')
const mutate = (key, index, value) => {
  const packet = frame(key)
  packet[index] = value
  return packet
}

test('Unearthed Journey parses the real server PLAY map/world synchronization', () => {
  assert.deepEqual(decodeUnearthedSync(frame('mapFalse')), { kind: 'map', greenFlame: false })
  assert.deepEqual(decodeUnearthedSync(frame('mapTrue')), { kind: 'map', greenFlame: true })
  assert.deepEqual(decodeUnearthedSync(frame('world')), { kind: 'world' })
})

test('Unearthed Journey parses both booleans and accepts either compound member order', () => {
  const a = frame('playerDefault')
  assert.deepEqual(decodeUnearthedSync(a), { kind: 'player', eggSpawner: true, sit: false })
  assert.deepEqual(decodeUnearthedSync(frame('playerAlternate')), { kind: 'player', eggSpawner: false, sit: true })
  const firstEnd = 8 + a.readUInt16BE(5)
  const swapped = Buffer.concat([a.subarray(0, 4), a.subarray(firstEnd, a.length - 1),
    a.subarray(4, firstEnd), a.subarray(a.length - 1)])
  assert.deepEqual(decodeUnearthedSync(swapped), decodeUnearthedSync(a))
})

test('Unearthed Journey rejects future/GUI IDs, invalid lengths and unsupported kinds', () => {
  assert.throws(() => decodeUnearthedSync(mutate('mapTrue', 0, 127)), /discriminator/)
  assert.throws(() => decodeUnearthedSync(mutate('mapTrue', 4, 2)), /saved data type/)
  assert.throws(() => decodeUnearthedSync(Buffer.from([0x81, 0])), /discriminator/)
  assert.throws(() => decodeUnearthedSync(Buffer.alloc(MAX_PACKET_BYTES + 1)), /packet length/)
  assert.throws(() => decodeUnearthedSync('bad'), /packet length/)
})

test('Unearthed Journey rejects wrong NBT structure, unknown or duplicate names, and non-boolean values', () => {
  const map = frame('mapTrue')
  assert.throws(() => decodeUnearthedSync(mutate('mapTrue', 5, 11)), /NBT root/)
  assert.throws(() => decodeUnearthedSync(mutate('world', 7, 1)), /NBT root/)
  assert.throws(() => decodeUnearthedSync(mutate('mapTrue', 8, 2)), /NBT byte tag/)
  assert.throws(() => decodeUnearthedSync(mutate('mapTrue', 11, 0x70)), /map key/)
  assert.throws(() => decodeUnearthedSync(mutate('mapTrue', map.length - 2, 2)), /Invalid boolean/)
  const p = frame('playerDefault')
  const firstEnd = 8 + p.readUInt16BE(5)
  const shorter = p.subarray(4, firstEnd).length === 7 ? p.subarray(4, firstEnd) : p.subarray(firstEnd, -1)
  const duplicated = Buffer.concat([p.subarray(0, 4), shorter, shorter, Buffer.from([0])])
  assert.throws(() => decodeUnearthedSync(duplicated), /repeated/)
})

test('Unearthed Journey rejects every truncation and any trailing byte', () => {
  for (const hex of Object.values(goldenHex)) {
    const data = Buffer.from(hex, 'hex')
    for (let len = 0; len < data.length; len++) assert.throws(() => decodeUnearthedSync(data.subarray(0, len)))
    assert.throws(() => decodeUnearthedSync(Buffer.concat([data, Buffer.from([0])])), /trailing/)
  }
})

test('Unearthed Journey remains passive and is not active in the default policy', () => {
  const packet = frame('playerDefault')
  const events = []
  const client = { write () { assert.fail('Observer must not send packets') } }
  assert.equal(unearthedObserver.version, VERSION)
  assert.equal(unearthedObserver.play(packet, client, (...args) => events.push(args)), undefined)
  assert.deepEqual(events, [['pw2_unearthed_sync_observed', { kind: 'player', bytes: packet.length }]])
  assert.equal(unearthedObserver.login, undefined)
  assert.equal(buildPolicy().channels.has(CHANNEL), false)
})
