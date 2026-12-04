#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { decodeLootrClientbound } = require('./lootr')
const EXPECTED = {
  open: { kind: 'open', entityId: 733 },
  close: { kind: 'close', entityId: 733 },
  'open-signed': { kind: 'open', entityId: -733 },
  model: { kind: 'model', pos: { x: -77, y: -20, z: 849 } },
  'model-limits': { kind: 'model', pos: { x: -33554432, y: -2048, z: 33554431 } }
}

if (process.argv.length !== 3) throw new Error('Usage: node lootr-golden.js ORIGINAL_JAVA_SAMPLE_DIR')
for (const [name, expected] of Object.entries(EXPECTED)) {
  const bytes = fs.readFileSync(path.join(process.argv[2], name + '.bin'))
  const value = decodeLootrClientbound(bytes)
  assert.deepEqual(value, expected)
  console.log(JSON.stringify({ event: 'lootr_java_codec_verified', sample: name, hex: bytes.toString('hex'), value }))
}

const { Reader } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { CART_TYPE, installLootrEntityRegistry, decodeLootrForgeSpawn, createLootrCartProjection } = require('./lootr-spawn')
const file = name => fs.readFileSync(path.join(process.argv[2], name + '.bin'))
const registry = installLootrEntityRegistry(readSnapshot(new Reader(file('entity-registry'))))
const bytecode = file('forge-cart-spawn')
const spawn = decodeLootrForgeSpawn(bytecode, registry)
assert.equal(spawn.typeId, registry.typeIdFor(CART_TYPE))
assert.equal(spawn.entityId, 733)
assert.equal(spawn.uuid, '00112233-4455-6677-8899-aabbccddeeff')
assert.deepEqual(spawn.pos, { x: 1.25, y: 64.5, z: -7.75 })
assert.deepEqual(spawn.velocity, { x: 1000, y: -2000, z: 4000 })
const view = createLootrCartProjection(registry)
view.lootrHandler.play(file('open'))
assert.equal(view.state().carts.size, 0)
view.receiveForgeCartSpawn(bytecode)
view.lootrHandler.play(file('open'))
assert.equal(view.state().carts.get(733), true)
view.lootrHandler.play(file('close'))
assert.equal(view.state().carts.get(733), false)
view.removeCart(733)
assert.equal(view.state().known.size, 0)
assert.equal(view.state().carts.size, 0)
console.log(JSON.stringify({ event: 'lootr_real_forge_spawn_verified', hex: bytecode.toString('hex'), spawn }))
