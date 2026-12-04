'use strict'
const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { Reader, str, integer } = require('../codecs')
const { FTB_STARTUP_IDS, packFtbStartupReceivers, inspectFtbQuestTypeTables } = require('./pack-ftb-startup')
const fixture = readFileSync(process.env.OMNI_FTB_STARTUP_WRITERS ?? __dirname + '/pack-ftb-startup-writers.hex', 'utf8')
  .trim().split(/\r?\n/).map(hex => { assert.match(hex, /^(?:[0-9a-f]{2})+$/); return Buffer.from(hex, 'hex') })

function parse (packet) {
  const r = new Reader(packet)
  const id = r.resource()
  const receive = packFtbStartupReceivers().get(id)
  if (!receive) throw new Error('Unregistered fixture ID')
  const event = receive(r)
  r.finish()
  return event
}

test('exact Java team startup encodes real properties without exposing private identities', () => {
  const event = parse(fixture[0])
  assert.deepEqual(event, { kind: 'ftb_teams_sync', teamCount: 1, playerCount: 1, onlineCount: 1,
    fullSync: true, selfTeam: { type: 'party', removed: false, propertyCount: 3, memberCount: 0,
      rankCounts: {}, settings: { freeToJoin: true, maxMessageHistory: 20 } } })
  assert.doesNotMatch(JSON.stringify(event), /PrivateTest|Test Party|00112233/)
})

test('exact Java startup history, presence and editor permission are passive and fully consumed', () => {
  assert.deepEqual(parse(fixture[1]), { kind: 'ftb_teams_history', messages: 1 })
  assert.deepEqual(parse(fixture[2]), { kind: 'ftb_teams_presence', online: true })
  assert.deepEqual(parse(fixture[3]), { kind: 'ftb_quests_editor_permission', allowed: false })
  assert.equal(packFtbStartupReceivers().has(FTB_STARTUP_IDS.quests), false)
})

test('bytecode verified member rank ordinal resolves owner and a bad ordinal fails', () => {
  const menu = new Reader(fixture[0]); menu.resource()
  const keyEnd = fixture[0].indexOf('20', fixture[0].indexOf('max_msg_history_size')) + 2
  const slice = Buffer.concat([fixture[0].subarray(0, keyEnd), Buffer.from([1]),
    Buffer.from('10112233445566778899aabbccddeeff06', 'hex'), fixture[0].subarray(keyEnd + 1)])
  const event = parse(slice)
  assert.equal(event.selfTeam.memberCount, 1)
  assert.deepEqual(event.selfTeam.rankCounts, { owner: 1 })
  slice[keyEnd + 17] = 7
  assert.throws(() => parse(slice), /VarInt/)
})

test('strict truncation/trailing data, unsupported properties, and malformed components fail', () => {
  for (const packet of fixture) {
    assert.throws(() => parse(packet.subarray(0, -1)))
    assert.throws(() => parse(Buffer.concat([packet, Buffer.from([255])])), /trailing/)
  }
  const data = Buffer.from(fixture[0])
  data.write('potato', data.indexOf('string'))
  assert.throws(() => parse(data), /property type/)
  const bad = Buffer.from(fixture[1]); bad[bad.indexOf('{')] = 35
  assert.throws(() => parse(bad), /Malformed FTB component/)
})

test('quest bootstrap framing is strict diagnostics only, not an advertised parser', () => {
  const header = Buffer.concat([integer(1), str('ftbquests:item'), integer(7), integer(1), str('ftbquests:item'), integer(1)])
  const parsed = inspectFtbQuestTypeTables(Buffer.concat([header, Buffer.from([0])]))
  assert.deepEqual(parsed, { tasks: new Map([['ftbquests:item', 7]]), rewards: new Map([['ftbquests:item', 1]]),
    bytesBeforeRoot: header.length, graphBytes: 1 })
  assert.throws(() => inspectFtbQuestTypeTables(header), /Missing/)
  assert.throws(() => parse(Buffer.concat([str(FTB_STARTUP_IDS.quests), header])), /Unregistered/)
})
