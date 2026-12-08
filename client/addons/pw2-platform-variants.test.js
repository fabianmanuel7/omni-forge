'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { integer, str } = require('../codecs')
const { CHANNEL, VERSION, KEYS, decodePw2PlatformVariants: decode, startPw2PlatformVariantProjection: start } = require('./pw2-platform-variants')
const login = { entityId: 7, worldName: 'minecraft:overworld' }
function raw (id, pairs) {
  return Buffer.concat([Buffer.of(1), integer(id), integer(pairs.length), ...pairs.flatMap(([key, json]) => [str(key), str(json)])])
}
const frame = (id, pairs) => raw(id, pairs.map(([k, v]) => [k, JSON.stringify(v)]))
const scope = path.resolve(__dirname, '../../evidence/fixtures')
test('only pinned Platform channel and canonical original writer subset; retain exact order and duplicate keys', () => {
  assert.equal(CHANNEL, 'platform:networking'); assert.equal(VERSION, '2'); assert.equal(KEYS.length, 7)
  assert.equal(readFileSync(path.join(scope, 'pw2-native-channels.tsv'), 'utf8').split('\n').filter(s=>s.startsWith(CHANNEL + '\t')).join(''),
    [CHANNEL, VERSION, 'rejected', 'simple', 1].join('\t'))
  const rows = KEYS.map((k, i) => [k, 'minecraft:v/' + i])
  rows.push([KEYS[0], 'other-space:next.final'])
  const decoded = decode(frame(39999, rows)); assert.ok(Object.isFrozen(decoded) && Object.isFrozen(decoded.entries))
  assert.equal(decoded.entityId, 39999); assert.deepEqual(decoded.entries, rows.map(([key, value]) => ({ key, value })))
  for (const entry of decoded.entries) assert.ok(Object.isFrozen(entry))
  assert.deepEqual(decode(frame(0, [])), { entityId: 0, entries: [] })
})
test('reject before application: malformed lengths/varints, noncanonical JSON, unqualified keys and tails', () => {
  const good = frame(128, [[KEYS[0], 'minecraft:pale']])
  for(let i = 0; i < good.length; i++) assert.throws(() => decode(good.subarray(0, i)))
  for (const bad of [null, Buffer.of(0,0,0), Buffer.of(1,128,0,0), Buffer.concat([good,Buffer.of(0)]), Buffer.of(1,0,17),
    raw(0, [['minecraft:cow', '"a:x"']]), raw(0, [[KEYS[1], '"Bad:Name"']]), raw(0, [[KEYS[1], '"a:b\n"']]),
    raw(0, [[KEYS[3], '{}']]), raw(0, [[KEYS[3], 'null']]), raw(0, [[KEYS[3], ' "a:x"']]),
    raw(0, [[KEYS[3], '"a:\\u0062"']]), raw(0, [[KEYS[3], '"b"']]), raw(0, [[KEYS[0], '"a:'+'b'.repeat(512)+'"']])]) assert.throws(() => decode(bad))
})
test('current observed recipient only: duplicate last wins, independent spawns/world epochs, close on gap or malformed frame', () => {
  const a = start(login); const b = start(login)
  const orb = () => a.observeWorld('spawn_entity_experience_orb', { entityId: 8, x: 0, y: 0, z: 0, count: 1 })
  orb()
  const p = frame(8, [[KEYS[0], 'example:a'], [KEYS[1], 'example:c'], [KEYS[0], 'example:b']])
  const state = a.receive(p)
  assert.equal(state.appliedEntries, 3); assert.deepEqual(state.values, {[KEYS[0]]: 'example:b',[KEYS[1]]: 'example:c'})
  assert.equal(a.get(8), state.values); assert.equal(a.get(7), undefined); assert.equal(b.get(7), undefined)
  assert.ok(Object.isFrozen(state.values)); a.observeWorld('entity_destroy', {entityIds: [8]})
  orb(); assert.equal(a.get(8), undefined)
  a.receive(frame(7, [[KEYS[6], 'minecraft:classic']]))
  a.observeWorld('respawn', {worldName:'minecraft:overworld'}); assert.equal(a.get(7), undefined)
  assert.throws(() => a.receive(p), /unproven/); assert.throws(() => a.get(7), /closed/)
  assert.throws(() => b.receive(Buffer.of(0))); assert.throws(() => b.get(7), /closed/)
})
const nativeDir = process.env.OMNI_PW2_PLATFORM_VARIANTS_DIR
test('same boot: original registered writer, read/rewrite, seven loaded keys and ordered holder updates at reused ID', { skip: !nativeDir }, () => {
  const [header,...rows] = readFileSync(path.join(nativeDir,'platform-variants-native.tsv'),'utf8').trimEnd().split('\n')
  assert.equal(header,'kind\tname\tvalue')
  const fields = rows.map(row => row.split('\t')); assert.equal(fields.length,11)
  const original = fields.slice(0,7); assert.deepEqual(original.map(row=>row[0]), Array(7).fill('key'))
  assert.deepEqual(original.map(row=>row[1]),KEYS); assert.deepEqual(original.map(row=>row[2]),
    ['minecraft:temperate','minecraft:temperate','minecraft:temperate','minecraft:pale','minecraft:tabby','minecraft:temperate','minecraft:classic'])
  const packets = fields.filter(row=>row[0]==='frame')
  const entities = fields.filter(row=>row[0]==='entity')
  assert.equal(entities.length,2); assert.equal(packets.length,2); assert.equal(entities[0][1],entities[1][1])
  assert.notEqual(entities[0][2],entities[1][2])
  for(let i=0;i<2;i++) {
    const [_, n, hex] = packets[i]; assert.equal(n,String(i)); assert.match(hex,/^(?:[a-f0-9]{2})+$/)
    const values=decode(Buffer.from(hex,'hex'))
    assert.equal(String(values.entityId),entities[i][1])
    assert.deepEqual(values.entries,[...KEYS.map(key=>({key,value:'omni_fixture:round_'+i+'/'+key.split(':')[1]})), {key:KEYS[0],value:'omni_fixture:last_'+i}])
  }
})
