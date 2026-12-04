'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { integer } = require('../codecs')
const {
  EARLY_REGISTRATION, REGISTER, UNREGISTER, decodeFabricEarlyRegistration, encodeFabricEarlyRegistration,
  decodeFabricPlayRegistration, encodeFabricPlayRegistration, createPackFabricNetworkingSession
} = require('./pack-fabric-networking')
const { decodeFabricDirectRegistry, createFabricDirectRegistryObserver } = require('./pack-fabric-networking-registry')

const golden = new Map(readFileSync(process.env.OMNI_FABRIC_GOLDEN ?? join(__dirname, 'pack-fabric-networking-golden.txt'), 'utf8')
  .trimEnd().split('\n').map(row => {
    const [prefix, name, hex] = row.split(' ')
    assert.equal(prefix, 'OMNI_FABRIC')
    return [name, Buffer.from(hex, 'hex')]
  }))

test('native early query uses independently implemented local receivers, not remote declarations', () => {
  const request = golden.get('query')
  assert.deepEqual(decodeFabricEarlyRegistration(request), ['example:receive', 'example:menu'])
  assert.deepEqual(encodeFabricEarlyRegistration(['fixture:only_local']), golden.get('reply'))
  assert.deepEqual(createPackFabricNetworkingSession().login(request), golden.get('empty'))
  const fabric = createPackFabricNetworkingSession({ receivers: new Map([['fixture:only_local', b => b.length]]) })
  assert.deepEqual(fabric.login(request), golden.get('reply'))
  assert.deepEqual(fabric.state().remoteChannels, ['example:receive', 'example:menu'])
  assert.equal(fabric.receivePlay('fixture:only_local', Buffer.from([1])), 1)
  assert.throws(() => fabric.receivePlay('example:menu', Buffer.alloc(0)), /No local/)
  assert.throws(() => fabric.login(request), /Repeated/)
  assert.throws(() => createPackFabricNetworkingSession({ receivers: new Map([[EARLY_REGISTRATION, () => {}]]) }), /real local/)
})

test('phase-specific registration formats enforce canonical bounds and remote notices are advisory', () => {
  const names = ['example:receive', 'example:menu']
  const registration = Buffer.from(names.join('\0'))
  assert.deepEqual(encodeFabricPlayRegistration(names), registration)
  assert.equal(encodeFabricPlayRegistration([]), null)
  assert.deepEqual(decodeFabricPlayRegistration(registration), names)
  assert.throws(() => decodeFabricPlayRegistration(Buffer.from('example:receive\0')), /identifier/)
  assert.throws(() => decodeFabricPlayRegistration(Buffer.from([255])), /ASCII/)
  assert.throws(() => encodeFabricEarlyRegistration(['a:b', 'a:b']), /duplicate/)
  assert.throws(() => decodeFabricEarlyRegistration(integer(2049)), /VarInt/)
  assert.throws(() => decodeFabricEarlyRegistration(Buffer.from([0, 0])), /trailing/)
  const fabric = createPackFabricNetworkingSession()
  fabric.login(golden.get('empty'))
  fabric.playRegistration(REGISTER, registration)
  fabric.playRegistration(UNREGISTER, Buffer.from('example:menu'))
  assert.deepEqual(fabric.state().remoteChannels, ['example:receive'])
  assert.deepEqual(fabric.state().receiveChannels, [])
})

test('original Fabric direct registry writer demonstrates signed namespace transitions and empty terminator', () => {
  const registry = ':item'
  const expected = new Map([
    ['fixture:high', 20], ['fixture:higher', 21], ['fixture:gap', 29],
    ['minecraft:small', 1], ['minecraft:second', 2]
  ])
  const frame = golden.get('registry')
  assert.deepEqual(decodeFabricDirectRegistry(frame), new Map([['minecraft' + registry, expected]]))
  const observer = createFabricDirectRegistryObserver({
    validateEntry: (registryName, name, id) => registryName === 'minecraft:item' && expected.get(name) === id
  })
  assert.equal(observer.observe(frame.subarray(0, 12)), null)
  assert.equal(observer.observe(frame.subarray(12)), null)
  assert.deepEqual(observer.observe(Buffer.alloc(0)), { registries: 1, entries: 5 })
  assert.throws(() => observer.observe(Buffer.alloc(0)), /terminator/)
  const strict = createFabricDirectRegistryObserver({ validateEntry: () => false })
  strict.observe(frame)
  assert.throws(() => strict.observe(Buffer.alloc(0)), /not independently verified/)
  assert.throws(() => decodeFabricDirectRegistry(frame.subarray(0, -1)), /end of packet/)
})
