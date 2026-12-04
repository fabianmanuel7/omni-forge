'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { integer, str } = require('../codecs')
const { decodePonderClientbound, createPonderAdapter } = require('./ponder')
const { ponderCommandArgumentTypes, installPonderCommands } = require('./ponder-registries')

const packet = (kind, name, contents) => Buffer.concat([integer(kind), str(name), str(contents)])

test('Ponder accepts only two clientbound wire forms', () => {
  assert.deepEqual(decodePonderClientbound(packet(1, 'test', 'prueba local: café')),
    { kind: 'action', action: 'test', value: 'prueba local: café' })
  assert.deepEqual(decodePonderClientbound(packet(2, 'ponder:client.comfyReading', 'true')),
    { kind: 'config', path: 'ponder:client.comfyReading', value: 'true' })
  assert.throws(() => decodePonderClientbound(packet(0, 'path', 'value')), /Unsupported.*clientbound/)
  assert.throws(() => decodePonderClientbound(Buffer.concat([packet(1, 'test', 'x'), Buffer.from([0])])), /trailing/)
  assert.throws(() => decodePonderClientbound(Buffer.from([1, 1, 0xff, 0])), /UTF-8/i)
  assert.throws(() => decodePonderClientbound(packet(1, 'test', 'a'.repeat(32768))), /UTF-16 length/)
})

test('Ponder records real headless actions without writing a response', () => {
  const a = createPonderAdapter()
  const events = []
  const fake = { write () { assert.fail('Ponder sent a response') } }
  const report = (name, data) => events.push([name, data])
  for (const args of [[1, 'test', 'prueba local: café'], [1, 'openPonder', 'ponder:tags'],
    [1, 'reloadPonder', ''], [1, 'configScreen', 'ponder:client.placementAssist']]) {
    assert.equal(a.handler.play(packet(...args), fake, report), undefined)
  }
  assert.deepEqual(events, [
    ['ponder_test_message', { message: 'prueba local: café' }],
    ['ponder_view_requested', { kind: 'tags' }],
    ['ponder_reloaded', { generation: 1 }],
    ['ponder_view_requested', { kind: 'config-submenu', mod: 'ponder', type: 'client', key: 'placementAssist' }]
  ])
  assert.deepEqual(a.state().view, { kind: 'config-submenu', mod: 'ponder', type: 'client', key: 'placementAssist' })
})

test('Only audited Ponder client config targets are typed, in memory and per-session', () => {
  const a = createPonderAdapter()
  for (const args of [['client.comfyReading', 'true'], ['ponder:client.placementAssist.indicatorType', 'TRIANGLE'],
    ['ponder:CLIENT.placementAssist.indicatorScale', '1.25']]) a.handler.play(packet(2, ...args))
  const s = a.state()
  assert.deepEqual(s.config, { comfyReading: true, editingMode: false, 'placementAssist.indicatorType': 'TRIANGLE',
    'placementAssist.indicatorScale': 1.25 })
  s.config.comfyReading = false
  assert.equal(a.state().config.comfyReading, true)
  assert.equal(createPonderAdapter().state().config.comfyReading, false)
  for (const args of [['ponder:common.comfyReading', 'true'], ['foreign:client.comfyReading', 'true'],
    ['client.test', 'true'], ['client.placementAssist.indicatorScale', 'Infinity']]) {
    assert.throws(() => a.handler.play(packet(2, ...args)))
  }
})

test('Optional Create 6.0.8 action schemas require explicit configuration', () => {
  const disabled = createPonderAdapter()
  const enabled = createPonderAdapter({ includeCreateActions: true })
  assert.throws(() => disabled.handler.play(packet(1, 'overlayReset', '')), /Unconfigured/)
  for (const args of [['rainbowDebug', 'true'], ['overlayReset', ''], ['overlayScreen', ''],
    ['experimentalLighting', ''], ['fabulousWarning', ''], ['zoomMultiplier', '2'],
    ['camAngleYawTarget', '4.5'], ['camAnglePitchTarget', '-18'], ['camAngleFunction', 'EXPONENTIAL:0.25']]) {
    assert.equal(enabled.handler.play(packet(1, ...args)), undefined)
  }
  assert.deepEqual(enabled.state().create, { rainbowDebug: true, overlayOffset: [0, 0], experimentalLighting: true,
    ignoreFabulousWarning: true, zoomMultiplier: 2, camAngleYawTarget: 4.5, camAnglePitchTarget: -18,
    animation: { mode: 'EXPONENTIAL', speed: 0.25 } })
  enabled.handler.play(packet(1, 'camAngleFunction', 'LINEAR'))
  assert.deepEqual(enabled.state().create.animation, { mode: 'LINEAR', speed: -1 })
  assert.throws(() => enabled.handler.play(packet(1, 'unknown', 'x')), /Unsupported Ponder action/)
})

test('Ponder command singleton has zero wire bytes; map factory is independent', () => {
  const t = ponderCommandArgumentTypes()
  assert.deepEqual([...t], [['ponder:config_path', 'void']])
  t.clear()
  assert.equal(ponderCommandArgumentTypes().size, 1)
  const client = { version: '1.20.1' }
  const snapshot = { entries: new Map([['brigadier:bool', 0], ['ponder:config_path', 53]]),
    aliases: new Map(), overrides: new Map(), blocked: [] }
  installPonderCommands(snapshot, client)
  const fields = client.customPackets['1.20'].types.forge_command_node[1]
    .find(field => field.name === 'extraNodeData').type[1].fields[2][1]
  assert.equal(fields.find(field => field.name === 'parser').type[1].mappings[53], 'ponder:config_path')
  assert.equal(fields.find(field => field.name === 'properties').type[1].fields['ponder:config_path'], 'void')
})
