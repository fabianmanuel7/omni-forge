'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { createDeserializer, createSerializer } = require('minecraft-protocol')
const { integer, str } = require('../codecs')
const { createMixedRecipeObserver } = require('./mixed-recipe-observer')
const packet = (type, body) => Buffer.concat([integer(1), str(type), str('fixture:recipe'), body])
test('raw recipe bridge validates the body before publishing normalized state', () => {
  const observer = createMixedRecipeObserver()
  const client = Object.assign(new EventEmitter(), { version: '1.20.1' })
  const errors = []
  client.on('error', err => errors.push(err.message))
  observer.install({ entries: new Map([['alexsmobs:bison_upgrade', 42], ['unknown:wire', 43]]), aliases: new Map(), overrides: new Map(), blocked: [] }, client)
  const base = { version: client.version, customPackets: client.customPackets, state: 'play' }
  const encoder = createSerializer({ ...base, isServer: true })
  const decoder = createDeserializer({ ...base, isServer: false })
  function send (body) {
    const raw = encoder.createPacketBuffer({ name: 'declare_recipes', params: { body } })
    const p = decoder.parsePacketBuffer(raw).data
    client.emit(p.name, p.params)
  }
  send(packet('alexsmobs:bison_upgrade', Buffer.from([3])))
  assert.deepEqual(observer.state(), { count: 1, updates: 1 })
  send(packet('unknown:wire', Buffer.from([3])))
  assert.equal(errors.length, 1)
  assert.match(errors[0], /Unimplemented/)
  assert.deepEqual(observer.state(), { count: 1, updates: 1 })
})
