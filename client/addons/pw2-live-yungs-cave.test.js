'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { CHANNEL, VERSION, createPw2LiveYungsCaveHandler: create } = require('./pw2-live-yungs-cave')

const shatter = Buffer.from('00c04ca00000000000402d0000000000004058480000000000', 'hex')
const storm = Buffer.from('010100000017f24b25a0bb2df4b20000007c', 'hex')
const empty = { sandstorm: null, lastShatter: null }
test('exact PW2 native table contains the two expected inbound-only YUNG registrations', () => {
  const dir = path.resolve(__dirname, '../../evidence/fixtures')
  function rows (files) {
    return files.flatMap(f => fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/))
      .map(line => line.split('\t')).filter(cells => cells[0] === CHANNEL).map(cells => cells.slice(1))
  }
  assert.deepEqual(rows(['pw2-native-channels.tsv']), [[VERSION, 'rejected', 'simple', '2']])
  const pkg = 'com.yungnickyoung.minecraft.yungscavebiomes.network.'
  assert.deepEqual(rows(fs.readdirSync(dir).filter(f => /^pw2-native-packets-\d+\.tsv$/.test(f))), [
    ['0', '0', pkg + 'IcicleShatterS2CPacket', 'PLAY_TO_CLIENT', 'true', 'true'],
    ['1', '1', pkg + 'SandstormSyncS2CPacket', 'PLAY_TO_CLIENT', 'true', 'true']
  ])
})
test('both exact writers apply bounded state, without client methods or sensitive telemetry', () => {
  const h = create()
  const client = new Proxy({}, { get: () => { throw new Error('unexpected client access') } })
  const events = []
  for (const payload of [shatter, storm]) assert.equal(h.play(payload, client, (...event) => events.push(event)), undefined)
  assert.deepEqual(events, [
    ['yungs_cave_icicle_shatter', { channel: CHANNEL }], ['yungs_cave_sandstorm_sync', { channel: CHANNEL }]
  ])
  assert.deepEqual(h.state().lastShatter, { x: -57.25, y: 14.5, z: 97.125 })
  assert.equal(h.state().sandstorm.seed, '-987654321012345678')
  assert.ok(Object.isFrozen(h.state().sandstorm))
  h.tick(23)
  assert.equal(h.state().sandstorm.active, true)
  h.tick()
  assert.equal(h.state().sandstorm.active, false)
  h.resetLevel()
  assert.deepEqual(h.state(), empty)
  h.play(shatter)
  const other = create()
  assert.deepEqual(other.state(), empty)
  h.disconnect()
  h.tick(500)
  assert.deepEqual(h.state(), empty)
  assert.throws(() => h.play(storm), /closed/)
  assert.doesNotThrow(() => other.play(storm))
})
test('every bad frame fails atomically before reporting, including every truncation and impossible duration', () => {
  const h = create()
  h.play(storm)
  const original = h.state()
  const samples = [Buffer.alloc(0), null, Buffer.from([128, 0]), Buffer.from([255]), Buffer.alloc(26), Buffer.concat([storm, Buffer.from([0])])]
  for (const input of [shatter, storm]) for (let length = 1; length < input.length; length++) samples.push(input.subarray(0, length))
  const mutations = [
    [shatter, b => b.writeDoubleBE(Infinity, 9)],
    [storm, b => { b[1] = 2 }],
    [storm, b => b.writeInt32BE(-1, 2)],
    [storm, b => b.writeInt32BE(-1, 14)],
    [storm, b => b.writeInt32BE(125, 2)]
  ]
  for (const [sample, mutate] of mutations) { const b = Buffer.from(sample); mutate(b); samples.push(b) }
  let reports = 0
  for (const bad of samples) assert.throws(() => h.play(bad, undefined, () => { reports++ }))
  assert.equal(reports, 0)
  assert.deepEqual(h.state(), original)
})
