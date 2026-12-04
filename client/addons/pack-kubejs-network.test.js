'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { Reader, integer, str } = require('../codecs')
const { createPackArchitecturyAdapter } = require('./pack-architectury-network')
const { SYNC_STAGES, ADD_STAGE, REMOVE_STAGE, createKubeJsStageObserver } = require('./pack-kubejs-network')

const id = '00112233-4455-6677-8899-aabbccddeeff'
const uuid = Buffer.from(id.replaceAll('-', ''), 'hex')
const frame = (name, raw) => Buffer.concat([str(name), raw])
const body = (...stages) => Buffer.concat([uuid, integer(stages.length), ...stages.map(str)])
const delta = stage => Buffer.concat([uuid, str(stage)])

test('KubeJS native passive stage snapshots replace state and deltas remain scoped to their player', () => {
  const model = createKubeJsStageObserver()
  const dispatcher = createPackArchitecturyAdapter({ inbound: model.readers })
  const client = { write: () => assert.fail('unexpected outbound action') }
  const play = (id, buf) => dispatcher.handler.play(frame(id, buf), client)
  assert.equal(play(ADD_STAGE, delta('brass')), undefined)
  assert.deepEqual(model.state().players.get(id), { complete: false, stages: ['brass'] })
  play(SYNC_STAGES, body('andesite', 'andesite', 'pruéba'))
  assert.deepEqual(model.state().players.get(id), { complete: true, stages: ['andesite', 'pruéba'] })
  play(REMOVE_STAGE, delta('andesite'))
  assert.deepEqual(model.state().players.get(id), { complete: true, stages: ['pruéba'] })
  play(SYNC_STAGES, body())
  assert.deepEqual(model.state().players.get(id), { complete: true, stages: [] })
  assert.throws(() => play('kubejs:reload_startup_scripts', Buffer.alloc(0)), /Unsupported/)
})

test('invalid stage frames do not mutate the observer', () => {
  const model = createKubeJsStageObserver()
  const dispatch = (name, raw) => model.readers.get(name)(new Reader(raw))
  for (const raw of [Buffer.concat([uuid, integer(4097)]), body(''), body('bad\u0000label'),
    body('x').subarray(0, -1), Buffer.concat([body('x'), Buffer.of(0)])]) assert.throws(() => dispatch(SYNC_STAGES, raw))
  assert.throws(() => dispatch(REMOVE_STAGE, Buffer.concat([delta('x'), Buffer.of(1)])), /trailing/)
  assert.equal(model.state().updates, 0)
})

const javaDir = process.env.OMNI_KUBEJS_STAGE_JAVA_DIR
test('exact Java KubeJS stage packet writers round-trip without game server', { skip: !javaDir }, () => {
  const model = createKubeJsStageObserver()
  const read = (id, name) => model.readers.get(id)(new Reader(readFileSync(join(javaDir, name + '.bin'))))
  assert.deepEqual(read(SYNC_STAGES, 'sync').stages, ['andesite', 'pruéba'])
  assert.equal(read(ADD_STAGE, 'add').stage, 'brass')
  assert.equal(read(REMOVE_STAGE, 'remove').stage, 'andesite')
  assert.deepEqual(model.state().players.get(id).stages, ['pruéba', 'brass'])
  assert.deepEqual(read(SYNC_STAGES, 'empty').stages, [])
})
