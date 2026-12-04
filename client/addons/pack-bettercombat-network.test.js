'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { gzipSync } = require('node:zlib')
const test = require('node:test')
const { str } = require('../codecs')
const { decodeBetterCombatNetwork: decode, createBetterCombatNetworkReceiver } = require('./pack-bettercombat-network')

const envelope = (name, ...body) => Buffer.concat([Buffer.from([0, 1]), str('bettercombat:' + name), ...body])
const registry = (chunks, gzip = false) => {
  const prefix = Buffer.alloc(5)
  prefix[0] = Number(gzip)
  prefix.writeInt32BE(chunks.length, 1)
  return envelope('weapon_registry', prefix, ...chunks.map(str))
}

test('typed registry replaces state; wrong direction and malformed packets do not mutate or send', () => {
  const observer = createBetterCombatNetworkReceiver()
  const sends = { write: () => assert.fail('unexpected send') }
  const packet = registry(['{"minecraft:stick":{"attack_range":3}}'])
  assert.equal(observer.handler.version, '1.0')
  assert.equal(observer.handler.play(packet, sends), undefined)
  assert.equal(observer.state().registry['minecraft:stick'].attack_range, 3)
  const wrongDirection = Buffer.from(packet)
  wrongDirection[1] = 0
  assert.throws(() => observer.handler.play(wrongDirection, sends), /clientbound envelope/)
  assert.throws(() => observer.handler.play(Buffer.concat([packet, Buffer.from([0])]), sends), /trailing/)
  assert.throws(() => observer.handler.play(envelope('unknown_future'), sends), /Unsupported Better Combat/)
  assert.equal(observer.state().updates, 1)
  observer.handler.play(registry(['{}']), sends)
  assert.deepEqual(observer.state().registry, {})
})

test('rejects mismatched JSON, chunk lengths, unsupported enum, bad base64 and oversized expansion', () => {
  assert.throws(() => decode(registry(['{"minecraft:stick":{}}'])), /registry schema/)
  assert.throws(() => decode(registry(['{', '}'])), /chunk length/)
  assert.throws(() => decode(registry([])), /chunk count/)
  assert.throws(() => decode(envelope('config_sync', str('[]'))), /config schema/)
  assert.throws(() => decode(registry(['{"minecraft:stick":{"attack_range":5,"attacks":[{"damage_multiplier":1,"angle":0,"upswing":0.5,"conditions":["UNKNOWN"]}]}}'])), /registry schema/)
  assert.throws(() => decode(registry(['abcdefgh*==='], true)), /base64/)
  const packed = gzipSync(Buffer.alloc(8 * 1024 * 1024 + 1, 0x20)).toString('base64')
  assert.throws(() => decode(registry(packed.match(/.{1,10000}/g), true)), /gzip payload/)
})

const dir = process.env.OMNI_BETTERCOMBAT_JAVA_DIR
test('exact original Java wrapper, ConfigSync, WeaponRegistry plain/gzip and both presentation writers', { skip: !dir }, () => {
  const file = n => fs.readFileSync(path.join(dir, n + '.bin'))
  const plain = decode(file('registry-plain'))
  const gzip = decode(file('registry-gzip'))
  assert.equal(plain.compressed, false)
  assert.equal(gzip.compressed, true)
  assert.deepEqual(gzip.entries, plain.entries)
  assert.equal(Object.keys(plain.entries).length, 64)
  assert.deepEqual(plain.entries['fixture:tool_63'].attacks[0].conditions, ['MOUNTED'])
  assert.deepEqual(plain.entries['fixture:tool_63'].attacks[0].swing_sound.id, 'bettercombat:swing')
  assert.equal(decode(file('config')).config.player_relations['minecraft:player'], 'NEUTRAL')
  assert.deepEqual(decode(file('animation')), {
    kind: 'attack_animation', playerId: 1987, animatedHand: 'OFF_HAND', animation: '!STOP!', length: 4.5, upswing: 0.75
  })
  assert.deepEqual(decode(file('sound')), {
    kind: 'attack_sound', position: [-1.5, 64, 82], sound: 'bettercombat:claymore', volume: 0.75, pitch: 1.5, seed: -9223372036854775801n
  })
})
