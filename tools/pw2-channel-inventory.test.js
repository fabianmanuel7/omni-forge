'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { buildReport, parseInventory } = require('./pw2-channel-inventory')

const channels = [
  'channel\tversion\tabsentFromClient\tstockRegistration\tobservedIds',
  'bagus_lib:channel\t2\trejected\tsimple\t2',
  'bountiful:play_sound_on_client\t1\trejected\tunobserved\t-',
  'forge:internal\t1\tnot-advertised\tsimple\t0'
].join('\n') + '\n'
const packets = [
  'channel\twireId\tregisteredId\tmessageClass\tdeclaredDirection\twriterPresent\treaderPresent',
  'bagus_lib:channel\t3\t3\tcom.example.Example$OptionalDirection\tunspecified\ttrue\ttrue',
  'bagus_lib:channel\t2\t258\tcom.example.Handshake\tLOGIN_TO_CLIENT\ttrue\tfalse'
].join('\n') + '\n'
const parse = (c = channels, p = packets) => parseInventory(Buffer.from(c), Buffer.from(p))

test('registration metadata keeps direction and observation separate from client behavior', () => {
  const report = buildReport(Buffer.from(channels), Buffer.from(packets))
  const a = report.channels.find(x => x.name === 'bagus_lib:channel')
  assert.deepEqual(a.messages.map(m => [m.wireId, m.registeredId, m.direction, m.readerPresent]), [
    [2, 258, 'LOGIN_TO_CLIENT', false], [3, 3, 'unspecified', true]
  ])
  assert.deepEqual(report.requiredDeclaredLoginChannels, ['bagus_lib:channel'])
  assert.deepEqual(report.registeredChannelsNotInStatus, ['forge:internal'])
  assert.equal(report.requiredChannels, 93)
  assert.equal(report.requiredSimpleChannels, 1)
  assert.equal(report.requiredRegisteredOnly, 1)
  assert.equal(report.requiredNotObserved, 91)
  assert.equal(report.requiredMessages, 2)
  assert.equal(report.requiredUnspecifiedDirections, 1)
  assert.match(report.nativeChannelsSha256, /^[\da-f]{64}$/)
  assert.match(report.nativePacketsSha256, /^[\da-f]{64}$/)
  assert.equal(report.channels.find(x => x.name === 'aether:main').observation, 'not-observed')
})

test('inconsistent or oversized registration sources cannot be reported as evidence', () => {
  for (const c of [
    channels.slice(0, -1), '\uFEFF' + channels, channels + channels.split('\n')[1] + '\n',
    channels.replace('unobserved\t-', 'unobserved\t0'), channels.replace('simple\t2', 'simple\t257')
  ]) assert.throws(() => parse(c))
  for (const p of [
    packets.slice(0, -1), packets.replace('\t258\t', '\t259\t'),
    packets.replace('\tunspecified\t', '\tPLAY_UNVERIFIED\t'),
    packets.replace('true\tfalse', 'yes\tno'), packets.replace('wireId', 'id'),
    packets.replace('bagus_lib:channel', 'bountiful:play_sound_on_client'),
    packets + packets.split('\n')[1] + '\n',
    packets.replace(/[^\n]+\n$/, '')
  ]) assert.throws(() => parse(channels, p))
  assert.throws(() => parseInventory(Buffer.alloc(513 * 1024), Buffer.from(packets)), /size/)
})

test('committed original Forge catalog reconciles every required STATUS channel without implying support', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const fixture = name => fs.readFileSync(path.join(__dirname, '..', 'evidence', 'fixtures', 'pw2-native-' + name + '.tsv'))
  const report = buildReport(fixture('channels'), Buffer.concat([0, 1, 2, 3].map(i => fixture('packets-' + i))))
  assert.deepEqual(report.statusDifferences, [])
  assert.equal(report.registeredChannels, 175)
  assert.equal(report.requiredChannels, 93)
  assert.equal(report.requiredSimpleChannels, 93)
  assert.equal(report.requiredRegisteredOnly, 0)
  assert.equal(report.requiredNotObserved, 0)
  assert.equal(report.requiredMessages, 844)
  assert.equal(report.requiredDistinctMessageClasses, 837)
  assert.equal(report.requiredUnspecifiedDirections, 422)
  assert.deepEqual(report.registeredChannelsNotInStatus, ['fml:handshake', 'fml:loginwrapper', 'fml:play'])
  assert.equal(report.nativeChannelsSha256, '6da41337d493e2a6abce8598bd9f3ca3923266b7bf8a95ab19cf2ab81def030d')
  assert.equal(report.nativePacketsSha256, 'c6a766cd2b6f511a8ed259eb7965baf4617a7795bbffc1323c2c1c991736e26d')
  const channel = name => report.channels.find(x => x.name === name)
  assert.ok(channel('bagus_lib:channel').messages.every(m => m.direction === 'unspecified'))
  assert.deepEqual(channel('bagus_lib:channel').messages.map(m => m.wireId), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  assert.deepEqual(channel('framework:handshake').messages.map(m => m.wireId), [1, 2, 3])
  assert.deepEqual(channel('deep_aether:deep_aether').messages, [])
  assert.deepEqual(report.requiredDeclaredLoginChannels, ['tacztweaks:handshake'])
})
