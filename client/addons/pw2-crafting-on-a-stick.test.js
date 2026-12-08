'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { inventory } = require('../../evidence/prehistoric-world-2-9.3.0.json')
const { CHANNEL, VERSION, OPEN_CURIOS, encodePw2CraftingOnAStickAction,
  decodePw2CraftingOnAStickServerbound } = require('./pw2-crafting-on-a-stick')

const NATIVE_PACKET = 'com.ofek2608.crafting_on_a_stick.network.SBOpenCurios'
const readTsv = (...parts) => readFileSync(join(__dirname, '../../evidence/fixtures', ...parts), 'ascii')
  .split('\n').map(line => line.split('\t')).filter(row => row[0] === CHANNEL)

test('stock STATUS and native Forge both pin exactly one PLAY_TO_SERVER Crafting on a Stick message', () => {
  assert.deepEqual(inventory.channels.filter(row => row[0] === CHANNEL), [
    ['crafting_on_a_stick:main', '1.0.0', false]
  ])
  assert.deepEqual(readTsv('pw2-native-channels.tsv'), [
    [CHANNEL, VERSION, 'rejected', 'simple', '1']
  ])
  assert.deepEqual([0, 1, 2, 3].flatMap(i => readTsv('pw2-native-packets-' + i + '.tsv')), [
    [CHANNEL, '0', '0', NATIVE_PACKET, 'PLAY_TO_SERVER', 'true', 'true']
  ])
})

test('explicit Curios action matches the original Java writer fixture and round trips canonically', () => {
  const first = encodePw2CraftingOnAStickAction(OPEN_CURIOS)
  assert.equal(readFileSync(join(__dirname, 'pw2-crafting-on-a-stick.golden.txt'), 'ascii'),
    'OMNI_PW2_CODEC ' + NATIVE_PACKET + ' ' + first.toString('hex') + '\n')
  assert.equal(decodePw2CraftingOnAStickServerbound(first), OPEN_CURIOS)
  first[0] = 1
  assert.deepEqual(encodePw2CraftingOnAStickAction(OPEN_CURIOS), Buffer.of(0))
})

test('no default, extra arguments, callbacks, clients, or unsupported actions can emit a frame', () => {
  const client = new Proxy({}, { get: () => assert.fail('The codec must not access a client') })
  for (const args of [[], [undefined], [null], [0], ['unknown'], [client],
    [[OPEN_CURIOS]], [{ type: OPEN_CURIOS }], [OPEN_CURIOS, client], [OPEN_CURIOS, null]]) {
    assert.throws(() => encodePw2CraftingOnAStickAction(...args), /explicit .* action/)
  }
})

test('rejects wrong discriminators of every value, truncation and all trailing data', () => {
  for (const packet of [null, Uint8Array.of(0), Buffer.alloc(0), Buffer.of(0, 0), Buffer.of(0, 1), Buffer.alloc(1024)]) {
    assert.throws(() => decodePw2CraftingOnAStickServerbound(packet), /serverbound frame/)
  }
  for (let id = 1; id < 256; id++) {
    assert.throws(() => decodePw2CraftingOnAStickServerbound(Buffer.of(id)), /serverbound frame/)
  }
})
