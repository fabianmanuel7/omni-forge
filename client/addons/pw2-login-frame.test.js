'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { createDeserializer } = require('minecraft-protocol/src/transforms/serializer')
const { integer, list, str } = require('../codecs')
const { datapackRegistries } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const { inspectPw2LoginFrame, decodePw2LoginFrame } = require('./pw2-login-frame')
const { MAX_BYTES } = require('./pw2-login-frame-nbt')

const overworld = 'minecraft:overworld'
const worlds = [overworld, 'minecraft:the_end']
const tinyNbt = Buffer.from([10, 0, 0, 0])
const flags = Buffer.from([0, 1, 0, 0])
const i64 = value => {
  const b = Buffer.alloc(8)
  b.writeBigInt64BE(value)
  return b
}
const seedHash = 0x0102030405060708n
const prefix = (worldList = list(worlds, str), age = Buffer.from([0, 0, 0xff])) =>
  Buffer.concat([Buffer.from([0, 0, 0x10, 0x92]), age, worldList])
const at = (x, y, z) => i64(BigInt.asIntN(64,
  (BigInt.asUintN(26, BigInt(x)) << 38n) | (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y))))
const death = Buffer.concat([Buffer.of(1), str(overworld), at(-17, 64, 35)])
const suffix = ({
  world = overworld, dimension = str(overworld), view = integer(6), simulation = integer(5),
  bools = flags, optional = Buffer.of(0), cooldown = integer(0)
} = {}) => Buffer.concat([
  dimension, str(world), i64(seedHash), integer(20), view, simulation, bools, optional, cooldown
])
const body = (first = prefix(), nbt = tinyNbt, tail = suffix()) => Buffer.concat([first, nbt, tail])

test('lab PW2 login reader locates the physical NBT and decodes both exact suffix layouts', () => {
  for (const [opts, expectedDeath, cooldown] of [
    [{}, null, 0],
    [{ optional: death, cooldown: integer(300) }, { dimension: overworld, x: -17, y: 64, z: 35 }, 300],
    [{ optional: Buffer.concat([Buffer.of(1), str(overworld), at(17, -64, -35)]) },
      { dimension: overworld, x: 17, y: -64, z: -35 }, 0]
  ]) {
    const packet = body(prefix(), tinyNbt, suffix(opts))
    const result = inspectPw2LoginFrame(packet)
    assert.equal(result.dimensionStart, prefix().length)
    assert.equal(result.dimensionEnd, prefix().length + tinyNbt.length)
    assert.deepEqual(result.dimensionCodec, tinyNbt)
    assert.deepEqual(result.metadata, {
      entityId: 4242, hardcore: false, gameMode: 0, previousGameMode: -1, worldNames: worlds,
      dimensionType: overworld, worldName: overworld, seedHash, maxPlayers: 20, viewDistance: 6, simulationDistance: 5,
      reducedDebug: false, showDeathScreen: true, debug: false, flat: false, deathLocation: expectedDeath, portalCooldown: cooldown
    })
    assert.throws(() => decodePw2LoginFrame(packet, datapackRegistries), /missing dimension codec key/)
  }
})

test('lab PW2 login reader rejects complete-frame truncation, trailing bytes, and displaced NBT delimiters', () => {
  for (const packet of [body(), body(prefix(), tinyNbt, suffix({ optional: death, cooldown: integer(300) }))]) {
    for (let i = 0; i < packet.length; i++) assert.throws(() => inspectPw2LoginFrame(packet.subarray(0, i)), 'truncation at ' + i)
    assert.throws(() => inspectPw2LoginFrame(Buffer.concat([packet, Buffer.of(0)])), /trailing/)
    assert.throws(() => inspectPw2LoginFrame(Buffer.concat([Buffer.of(0x28), packet])))
  }
  assert.throws(() => inspectPw2LoginFrame(body(prefix(), Buffer.concat([Buffer.of(0), tinyNbt]))), /root compound/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(), Buffer.concat([tinyNbt, Buffer.of(0)]))), /resource/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(), tinyNbt.subarray(0, -1))))
  assert.throws(() => inspectPw2LoginFrame(body(prefix(), Buffer.from([10, 0, 1, 120, 0]))), /unnamed root/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(Buffer.concat([Buffer.from([2, 18]), str(overworld).subarray(1), str(worlds[1])])))))
})

test('lab PW2 login reader rejects non-canonical modes, worlds, booleans and VarInts', () => {
  assert.throws(() => inspectPw2LoginFrame(body(prefix(integer(0)))), /Missing.*worlds/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(integer(65)))), /Invalid VarInt/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(list([overworld, overworld], str)))), /Repeated.*world/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(list(['\uFEFF' + overworld], str)))), /resource/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(list([overworld + '\n'], str)))), /resource/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(list([overworld], str), Buffer.of(2, 0, 0xff)))), /boolean/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(list([overworld], str), Buffer.of(0, 4, 0xff)))), /game mode/)
  assert.throws(() => inspectPw2LoginFrame(body(prefix(list([overworld], str), Buffer.of(0, 0, 0xfe)))), /game mode/)
  for (const options of [
    { world: 'wrong:dimension' }, { dimension: str('bad World') }, { view: integer(1025) },
    { view: Buffer.of(0x86, 0) }, { bools: Buffer.of(0, 1, 2, 0) },
    { optional: Buffer.of(2) }, { optional: Buffer.concat([Buffer.of(1), str(overworld)]) },
    { cooldown: Buffer.of(0x80, 0) }, { cooldown: Buffer.of(0xff, 0xff, 0xff, 0xff, 0x0f) }
  ]) assert.throws(() => inspectPw2LoginFrame(body(prefix(), tinyNbt, suffix(options))))
})

test('lab PW2 login reader rejects overbudget or structurally invalid dimension NBT', () => {
  const malformed = [
    Buffer.from('0a000009000001ffffffff00', 'hex'), // negative list length
    Buffer.from('0a0000090000000000000100', 'hex'), // nonempty END list
    Buffer.from('0a00000b00007fffffff00', 'hex'), // huge array
    Buffer.from('0a00000300095f5f70726f746f5f5f0000000000', 'hex'), // unsafe object key
    Buffer.concat([Buffer.from('0a0000', 'hex'), Buffer.from('0a0000'.repeat(49), 'hex'), Buffer.alloc(50)])
  ]
  const longArray = Buffer.concat([Buffer.from('0c000000010000', 'hex'), Buffer.alloc(MAX_BYTES)])
  malformed.push(Buffer.concat([Buffer.from('0a0000', 'hex'), longArray, Buffer.of(0)]))
  for (const nbt of malformed) assert.throws(() => inspectPw2LoginFrame(body(prefix(), nbt)))
})

const fixtures = process.env.OMNI_PW2_LOGIN_FRAME_DIR
function nativeFile (file, max) {
  const location = join(fixtures, file)
  const stat = statSync(location)
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, file)
  const value = readFileSync(location)
  assert.equal(value.length, stat.size)
  return value
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

test('both stock Forge login bodies yield the original NBT and the complete atomic datapack projection', { skip: !fixtures }, () => {
  const nbt = nativeFile('clientbound-login-dimension.nbt', MAX_BYTES)
  const [header, ...cases] = nativeFile('clientbound-login.tsv', 4096).toString('ascii').trimEnd().split('\n')
  assert.equal(header, 'file\tbodyBytes\tdimensionOffset\tdimensionBytes\tsuffixBytes\tworldCount\tregistryCount\tnativeReaderRemaining')
  assert.equal(cases.length, 2)
  const ranges = new Map(cases.map(line => {
    const [name, ...values] = line.split('\t')
    assert.equal(values.length, 7)
    assert.ok(values.every(v => /^(?:0|[1-9][0-9]*)$/.test(v)))
    return [name, values.map(Number)]
  }))
  assert.equal(ranges.size, 2)
  for (const [name, location, cooldown] of [
    ['clientbound-login.bin', null, 0],
    ['clientbound-login-death.bin', { dimension: overworld, x: -17, y: 64, z: 35 }, 300]
  ]) {
    const original = nativeFile(name, 1024 * 1024)
    const inspected = inspectPw2LoginFrame(original)
    assert.deepEqual(inspected.dimensionCodec, nbt, sha256(inspected.dimensionCodec))
    assert.equal(inspected.dimensionStart + nbt.length, inspected.dimensionEnd)
    assert.deepEqual(ranges.get(name), [
      original.length, inspected.dimensionStart, nbt.length, original.length - inspected.dimensionEnd,
      inspected.metadata.worldNames.length, 62, 0
    ])
    const { metadata, registries } = decodePw2LoginFrame(original, datapackRegistries)
    assert.equal(metadata.entityId, 4242)
    assert.equal(metadata.hardcore, false)
    assert.equal(metadata.gameMode, 0)
    assert.equal(metadata.previousGameMode, -1)
    assert.equal(metadata.dimensionType, overworld)
    assert.equal(metadata.worldName, overworld)
    assert.ok(metadata.worldNames.length >= 3 && metadata.worldNames.includes(overworld))
    assert.equal(metadata.seedHash, seedHash)
    assert.equal(metadata.maxPlayers, 20)
    assert.equal(metadata.viewDistance, 6)
    assert.equal(metadata.simulationDistance, 5)
    assert.equal(metadata.reducedDebug, false)
    assert.equal(metadata.showDeathScreen, true)
    assert.equal(metadata.debug, false)
    assert.equal(metadata.flat, false)
    assert.deepEqual(metadata.deathLocation, location)
    assert.equal(metadata.portalCooldown, cooldown)
    // Cross-check the pinned 1.20.1 ordinary protocol decoder offline. The
    // ID belongs only to this verification wrapper, not to the Java body.
    const wire = Buffer.concat([Buffer.of(0x28), original])
    const parsed = createDeserializer({ state: 'play', version: '1.20.1', noErrorLogging: true }).parsePacketBuffer(wire)
    assert.equal(parsed.data.name, 'login')
    assert.equal(parsed.metadata.size, wire.length)
    const vanilla = parsed.data.params
    assert.deepEqual(vanilla.worldNames, metadata.worldNames)
    assert.equal(vanilla.worldType, metadata.dimensionType)
    assert.equal(vanilla.worldName, metadata.worldName)
    assert.equal(BigInt(vanilla.hashedSeed.toString()), seedHash)
    assert.equal(vanilla.portalCooldown, cooldown)
    if (location === null) assert.equal(vanilla.death, undefined)
    else {
      const { dimension, ...position } = location
      assert.deepEqual(vanilla.death, { dimensionName: dimension, location: position })
    }
    assert.equal(registries.size, 56)
    assert.deepEqual(new Set(registries.keys()), new Set(datapackRegistries))
    let rows = 0
    for (const { byId, byName } of registries.values()) {
      assert.equal(byId.size, byName.size)
      for (const row of byId.values()) assert.equal(byName.get(row.name), row)
      rows += byId.size
    }
    assert.equal(rows, 339)
    for (const at of [inspected.dimensionStart, inspected.dimensionEnd - 1, inspected.dimensionEnd, original.length - 1]) {
      assert.throws(() => decodePw2LoginFrame(original.subarray(0, at), datapackRegistries))
    }
    assert.throws(() => decodePw2LoginFrame(Buffer.concat([original, Buffer.of(0)]), datapackRegistries), /trailing/)
  }
})
