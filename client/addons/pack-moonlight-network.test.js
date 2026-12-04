'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { integer, str } = require('../codecs')
const { decodeMoonlightNetwork, createMoonlightNetworkObserver } = require('./pack-moonlight-network')

const entityName = id => ({ 382: 'supplementaries:bomb', 385: 'supplementaries:slingshot_projectile' })[id]
const blockState = id => id === 83 ? { name: 'minecraft:oak_log' } : undefined
const lookup = { entityName, blockState }
function group (modId, name, content) {
  const body = Buffer.from(content)
  return Buffer.concat([Buffer.of(2), str(modId), str(name), integer(body.length), body])
}

function spawn (entity, tail) {
  const base = Buffer.alloc(53)
  base.writeInt32BE(123)
  Buffer.from('00112233445566778899aabbccddeeff', 'hex').copy(base, 4)
  base.writeDoubleBE(2.5, 20)
  base.writeDoubleBE(-5, 28)
  base.writeDoubleBE(1.25, 36)
  base.writeInt8(-2, 44)
  base.writeInt16BE(2000, 47)
  return Buffer.concat([Buffer.of(0), integer(entity), base, tail])
}

function pos (x, y, z) {
  const p = Buffer.alloc(8)
  p.writeBigUInt64BE((BigInt.asUintN(26, BigInt(x)) << 38n) |
    (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y)))
  return p
}

test('exact spawn tails, screen, and piston model consume complete bounded payloads', () => {
  const bomb = decodeMoonlightNetwork(spawn(382, Buffer.of(2)), lookup)
  assert.equal(bomb.entityType, 'supplementaries:bomb')
  assert.equal(bomb.uuid, '00112233-4455-6677-8899-aabbccddeeff')
  assert.deepEqual(bomb.additional, { variant: 'spiky' })
  assert.deepEqual(bomb.position, { x: 2.5, y: -5, z: 1.25 })
  assert.equal(bomb.velocity.x, 0.25)
  assert.equal(bomb.rotation.pitch, -2.8125)
  const extra = Buffer.alloc(20)
  extra.writeInt32BE(-1)
  extra.writeFloatBE(0.25, 4)
  extra.writeFloatBE(-0.5, 8)
  extra.writeFloatBE(5, 12)
  extra.writeFloatBE(20, 16)
  assert.deepEqual(decodeMoonlightNetwork(spawn(385, extra), lookup).additional, {
    ownerId: null, pitchIncrement: 0.25, yawIncrement: -0.5, pitch: 5, yaw: 20
  })
  assert.deepEqual(decodeMoonlightNetwork(Buffer.concat([Buffer.of(3), pos(-18, -63, 12), Buffer.of(5)]), lookup),
    { kind: 'open_screen', pos: { x: -18, y: -63, z: 12 }, direction: 'east' })
  assert.deepEqual(decodeMoonlightNetwork(Buffer.concat([Buffer.of(5), pos(-18, -63, 12), Buffer.of(2, 83, 1)]), lookup),
    { kind: 'moved_block', pos: { x: -18, y: -63, z: 12 }, direction: 'north', stateId: 83, block: 'minecraft:oak_log', extending: true })
  assert.throws(() => decodeMoonlightNetwork(spawn(382, Buffer.of(0, 1)), lookup), /trailing/)
})

test('passive synced config, login notification and fluid cache invalidation without writes', () => {
  let registry = { byId: new Map([[1, { name: 'minecraft:water', seq: 1 }]]) }
  const obs = createMoonlightNetworkObserver({ ...lookup, softFluids: () => registry })
  const client = { write: () => assert.fail('Moonlight observer sent a packet') }
  const reports = []
  const play = data => obs.handler.play(data, client, (...fields) => reports.push(fields))
  assert.equal(obs.handler.version, '0')
  assert.equal(obs.lookupFluid(1).seq, 1)
  registry = { byId: new Map([[1, { name: 'minecraft:water', seq: 2 }]]) }
  assert.equal(obs.lookupFluid(1).seq, 1)
  play(Buffer.of(1))
  assert.equal(obs.lookupFluid(1).seq, 2)
  play(Buffer.of(4))
  play(group('moonlight', 'moonlight-common.toml', '[settings]\nenabled = true\n'))
  assert.equal(obs.state().configs.get('moonlight').settings.enabled, true)
  assert.equal(obs.state().updates, 3)
  assert.deepEqual(reports.map(([, detail]) => detail.kind), ['finalize_fluids', 'login_notice', 'sync_config'])
  assert.throws(() => play(group('moonlight', '../moonlight-common.toml', 'a = 1')), /Unknown Moonlight/)
  assert.throws(() => play(Buffer.of(1, 0)), /trailing/)
  assert.throws(() => play(Buffer.of(6)), /Unsupported/)
  assert.equal(obs.state().updates, 3)
})

const configDirectory = process.env.OMNI_MOONLIGHT_COMMON_CONFIG_DIR
test('exact modpack common TOML bodies are accepted under their verified mod and filename bindings',
  { skip: !configDirectory }, () => {
    for (const modId of ['moonlight', 'immersive_weathering', 'supplementaries']) {
      const name = modId + '-common.toml'
      const content = readFileSync(join(configDirectory, name))
      const event = decodeMoonlightNetwork(group(modId, name, content))
      assert.equal(event.modId, modId)
      assert.ok(Object.keys(event.config).length)
    }
  })

const javaDirectory = process.env.OMNI_MOONLIGHT_NETWORK_JAVA_DIR
test('six exact Moonlight Java writer vectors decode without running a game server',
  { skip: !javaDirectory }, () => {
    const read = name => decodeMoonlightNetwork(readFileSync(join(javaDirectory, name + '.bin')))
    assert.deepEqual(read('fluids'), { kind: 'finalize_fluids' })
    assert.deepEqual(read('login'), { kind: 'login_notice' })
    assert.deepEqual(read('screen'), { kind: 'open_screen', pos: { x: -18, y: -63, z: 12 }, direction: 'east' })
    for (const modId of ['moonlight', 'immersive_weathering', 'supplementaries']) {
      const event = read(modId)
      assert.equal(event.modId, modId)
      assert.ok(Object.keys(event.config).length)
    }
  })
