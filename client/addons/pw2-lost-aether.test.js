'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { CHANNEL, VERSION, readPw2LostAether: read, startPw2LostAetherObservation: start } = require('./pw2-lost-aether')
const dir = join(__dirname, '../../evidence/fixtures')
const file = name => readFileSync(join(dir, name), 'utf8')
const golden = file('pw2-lost-aether-golden.txt')
const rows = golden.trim().split('\n').map(line => line.split(' '))
const player = rows.filter(row => row[0] === 'PLAYER').map(row => Buffer.from(row.at(-1), 'hex'))
const wing = id => { const b = Buffer.alloc(6); b.writeInt32BE(id, 1); b[5]=255; return b }

test('original channel registration and indexed original codec/player-holder vectors match', () => {
  assert.equal(createHash('sha256').update(golden).digest('hex'), '3a11b496d740c0342018fb3511cfe02251ae3ba4fe5f79939af82226c534c430')
  const matches = name => file(name).trim().split('\n').filter(line => line.startsWith(CHANNEL+'\t'))
  assert.deepEqual(matches('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', 2].join('\t')])
  const packets = [0,1,2,3].flatMap(i=>matches('pw2-native-packets-'+i+'.tsv'))
  assert.deepEqual(packets, ['SetWingTypePacket','SyncPlayerPacket'].map((name,i) => [CHANNEL,i,i,'com.legacy.lost_aether.network.'+name,'unspecified','true','true'].join('\t')))
  assert.equal(rows.length, 40); assert.equal(player.length,4)
  for (const [type,...values] of rows) {
    const v=read(Buffer.from(values.pop(),'hex'))
    assert.ok(Object.isFrozen(v))
    assert.deepEqual(v, type==='WING' ? { kind:'wing',entityId:+values[0],wingType:+values[1] } :
      { kind:'player',fogTime:+values[0],riseTime:+values[1],inKingFight:values[2]==='1' })
  }
})

test('only complete physical original producer shape is accepted; no NBT coercions', () => {
  const p=player[0]
  for (const b of [null, [], Buffer.alloc(0), Buffer.of(0x80,0), Buffer.of(2), Buffer.of(1,0), Buffer.of(1,10,0,0,0),
    Buffer.concat([p, Buffer.of(0)]),p.subarray(0,-1), p.subarray(1), Buffer.concat([wing(0),Buffer.of(0)]),
    Buffer.alloc(300)]) assert.throws(()=>read(b))
  for (const [i,v] of [[1,9],[2,1],[4,1],[7,215],[p.length-2,2]]) {
    const b=Buffer.from(p); b[i]=v; assert.throws(()=>read(b))
  }
  // Named compound order is irrelevant; duplicates are not the original three fields.
  const first=p.subarray(4,23); const rest=p.subarray(23,-1)
  assert.deepEqual(read(Buffer.concat([p.subarray(0,4),rest,first,Buffer.of(0)])),read(p))
  assert.throws(()=>read(Buffer.concat([p.subarray(0,-1),first,Buffer.of(0)])))
})

test('actual witnessed local identity is scoped to this world and session; wing records never invent holders', () => {
  const login={entityId:12,worldName:'minecraft:overworld'}
  const a=start(login); const b=start(login)
  assert.equal(a.readLocal(),null); assert.equal(a.receive(player[1]),'local-player-fields')
  assert.deepEqual(a.readLocal(),read(player[1])); assert.equal(b.readLocal(),null)
  assert.equal(a.receive(wing(12)),'witnessed-non-animal')
  a.observeWorld('spawn_entity_experience_orb',{entityId:15,x:0,y:0,z:0,count:1})
  assert.equal(a.receive(wing(15)),'witnessed-non-animal')
  a.observeWorld('entity_destroy',{entityIds:[15]})
  assert.throws(()=>a.receive(wing(15)),/unproven/)
  assert.throws(()=>a.receive(wing(40)),/unproven/)
  a.observeWorld('respawn',{worldName:'minecraft:overworld'}); assert.equal(a.readLocal(),null)
  a.receive(player[0]); assert.deepEqual(a.readLocal(),read(player[0]))
  a.observeWorld('unload_chunk',{}); assert.throws(()=>a.receive(player[1]),/unproven/)
  a.close(); assert.throws(()=>a.receive(player[2])); assert.throws(()=>a.readLocal())
  b.receive(player[3]); assert.deepEqual(b.readLocal(),read(player[3])); b.close()
})

test('an entity envelope, a known name, or an old token never proves a wing holder', () => {
  const a = start({ entityId: 12, worldName: 'minecraft:overworld' })
  a.receive(player[1])
  a.observeWorld('spawn_entity', { entityId: 99, objectUUID: '90000000-0000-4000-8000-000000000009',
    x: 0, y: 64, z: 0, type: 612, name: 'aether:flying_cow', wingCapability: true })
  assert.throws(() => a.receive(wing(99)), /unproven/)
  assert.throws(() => a.receive(player[2]), /unproven/) // incomparable local identity after an unmodeled factory
  a.observeWorld('respawn', { worldName: 'minecraft:overworld' })
  assert.equal(a.readLocal(), null)
  a.close()
})

const nativeDir = process.env.OMNI_PW2_LAC_HOLDERS_DIR
test('same stock boot: original holder membership, registry identity, original two recipient frames, spawn bodies',
  {skip: !nativeDir}, () => {
    const { Reader } = require('../codecs')
    const load = name => readFileSync(join(nativeDir, name), 'utf8').trimEnd().split('\n').map(line => line.split('\t'))
    const [rh,...registry] = load('pw2-entity-type-authority.tsv')
    assert.deepEqual(rh, ['name','id']); assert.equal(registry.length,1216)
    const ids = new Map(registry)
    const [header,...data] = load('lost-aether-holders.tsv')
    assert.deepEqual(header, ['type','registryId','runtimeClass','wingCapability','ownerMatches','spawnPacketClass','wingFrame','entityId','spawnBody'])
    assert.deepEqual(data.map(r=>r[0]), ['aether:flying_cow','aether:phyg','aether:moa','minecraft:cow'])
    assert.equal(new Set(data.map(r=>r[7])).size,4)
    for (const [i,row] of data.entries()) {
      const [name,reg,cls,wing,owner,spawn,sample,id,body] = row
      assert.equal(row.length,9); assert.equal(ids.get(name),reg); assert.match(id,/^\d+$/)
      assert.equal(wing,String(i<2)); assert.equal(owner,wing)
      const wantClass=['com.aetherteam.aether.entity.passive.FlyingCow','com.aetherteam.aether.entity.passive.Phyg',
        'com.aetherteam.aether.entity.passive.Moa','net.minecraft.world.entity.animal.Cow'][i]
      assert.equal(cls,wantClass)
      if(i<2) assert.deepEqual(read(Buffer.from(sample,'hex')), {kind:'wing',entityId:+id,wingType:0})
      else assert.equal(sample,'-')
      if (spawn === 'net.minecraft.network.protocol.game.ClientboundAddEntityPacket') {
        assert.match(body,/^(?:[a-f0-9]{2})+$/)
        const r = new Reader(Buffer.from(body,'hex'))
        assert.equal(r.count(0x7fffffff), +id); r.take(16); assert.equal(r.count(0x7fffffff),+reg)
        for(let i=0;i<3;i++) assert.ok(Number.isFinite(r.take(8).readDoubleBE()))
        r.take(3); assert.equal(r.count(0x7fffffff),0); r.take(6); r.finish()
      } else {
        assert.equal(spawn,'net.minecraft.network.protocol.game.ClientboundCustomPayloadPacket')
        assert.equal(body,'-') // no vanilla spawn evidence in this case
      }
    }
  })
