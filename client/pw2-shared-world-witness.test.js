'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PassThrough } = require('node:stream')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const mc = require('minecraft-protocol')
const { integer, str, Reader } = require('./codecs')
const { installPw2WorldEntityTypes, bindPw2CompactWorldEntityTypes, CART } = require('./pw2-live-world-entities-authority')
const { CHANNEL: L } = require('./addons/lootr')
const { CHANNEL: A } = require('./addons/pw2-lost-aether')
const { attachPw2SharedWorldWitness: attach } = require('./pw2-shared-world-witness')
const version = '1.20.1'
const enc = mc.createSerializer({ isServer: true, state: 'play', version })
const wire = (name, params) => enc.createPacketBuffer({name, params})
const login = id => wire('login', { entityId: id, worldName:'minecraft:overworld', worldType:'minecraft:overworld',
  isHardcore:false, gameMode:0, previousGameMode:-1, worldNames:['minecraft:overworld'],
  dimensionCodec:{type:'compound',name:'',value:{}}, hashedSeed:[0,0], maxPlayers:10,
  viewDistance:6, simulationDistance:6, reducedDebugInfo:false, enableRespawnScreen:true,
  isDebug:false, isFlat:false, portalCooldown:0 })
const custom = (channel, data) => wire('custom_payload', {channel,data})
const uuid = n => '90000000-0000-4000-8000-'+String(n).padStart(12,'0')
function cart (type, id, serial) {
  const body = Buffer.alloc(53); body.writeInt32BE(id)
  Buffer.from(uuid(serial).replaceAll('-',''),'hex').copy(body,4)
  return custom('fml:play', Buffer.concat([integer(0),integer(type),body,Buffer.of(0)]))
}
function animal (type,id,u) {
  return wire('spawn_entity',{entityId:id,type,objectUUID:uuid(u),x:5,y:50,z:9,
    yaw:0,pitch:0,headPitch:0,velocity:{x:0,y:0,z:0},objectData:0})
}
const msg = (channel,k,id,value) => {
  const bytes = Buffer.alloc(channel === A ? 6 : 5); bytes[0]=k; bytes.writeInt32BE(id,1)
  if (channel === A) bytes.writeInt8(value,5)
  return custom(channel,bytes)
}
const model = custom(L, Buffer.concat([Buffer.of(2), Buffer.alloc(8)]))
const player = Buffer.from(readFileSync(join(__dirname,'../evidence/fixtures/pw2-lost-aether-golden.txt'),'ascii')
  .trimEnd().split('\n').find(row => row.startsWith('PLAYER ')).split(' ').at(-1),'hex')
const keep = wire('keep_alive',{keepAliveId:[0,0]})
const delim = wire('bundle_delimiter',{})
function setup (t, options = {}) {
  const c = new mc.Client(false,version,undefined,true)
  const sock = new PassThrough(); c.setSocket(sock); c.state = 'play'; const session = {}
  const snapshot = file => ({entries:new Map(readFileSync(file,'utf8').trimEnd().split('\n').slice(1).map(s => {
    const [key,n]=s.split('\t'); return [key,+n]
  })),aliases:new Map(),overrides:new Map(),blocked:[]})
  let entityTypes
  if (options.native) {
    const r = new Reader(readFileSync(join(options.native,'forge-registry-28.bin')))
    assert.equal(r.count(255),3); const name = r.resource()
    assert.equal(name,'minecraft:entity_type'); assert.equal(r.bool(),true)
    const snap = require('./fml3').readSnapshot(r); r.finish()
    assert.deepEqual(snap.entries,snapshot(join(options.native,'pw2-entity-type-authority.tsv')).entries)
    entityTypes = bindPw2CompactWorldEntityTypes(session,require('./pw2-live-fluid-catalogs').installPw2LiveTailCatalog(name,snap))
  } else entityTypes = installPw2WorldEntityTypes(session,snapshot(join(__dirname,'pw2-live-world-entities-authority.tsv')))
  const calls = []
  const take = s => { assert.equal(s,sock); calls.push('owner'); return options.noOwner ? undefined : {session:options.wrongOwner ? {} : session,entityTypes} }
  const view = attach(c,(p,raw) => {
    assert.deepEqual(raw.dimensionCodec,Buffer.from('0a000000','hex')); calls.push('login'); return !options.reject
  },take)
  c.write = () => assert.fail('detached observer must not send')
  async function send (...parts) {
    sock.write(Buffer.concat(parts.flatMap(x=>[integer(x.length),x])))
    await new Promise(res=>setImmediate(res))
  }
  t.after(()=>{view.close(); sock.destroy()})
  return { view, ent: n=>entityTypes.getByName(n).id, send, calls, c }
}

test('interleaves two receivers on one physical login and a single consumed authority; ID reuse never revives values',async t=>{
  const {view:v,ent,send,calls,c} = setup(t); const ct=ent(CART), ft=ent('aether:flying_cow')
  await send(login(7),cart(ct,61,1),animal(ft,62,2),msg(L,0,61),msg(A,0,62,-14),
    msg(L,0,62),msg(A,0,61,100),custom(A,player),model,keep)
  assert.deepEqual(calls,['login','owner'])
  assert.equal(v.status,'observing'); assert.equal(v.cart(61).opened,true)
  assert.equal(v.wing(62).wingType,-14); assert.equal(v.wing(62).level,v.cart(61).level)
  assert.equal(v.cart(62),undefined); assert.equal(v.wing(61),undefined)
  assert.ok(Object.isFrozen(v.player())); assert.deepEqual(v.sectionRequest(),{x:0,y:0,z:0})
  await send(wire('entity_destroy',{entityIds:[61,62]}),animal(ft,61,1),cart(ct,62,2))
  assert.equal(v.wing(61),undefined); assert.equal(v.cart(62).opened,false)
  await send(msg(A,0,61,5),msg(L,1,62))
  assert.equal(v.wing(61).wingType,5); assert.equal(v.cart(61),undefined)
  assert.throws(()=>attach(c,()=>true,()=>null))
  await send(wire('unload_chunk',{chunkX:0,chunkZ:0}))
  assert.equal(v.sectionRequest(),undefined); assert.equal(v.wing(61),undefined)
  await send(msg(L,0,62)); assert.equal(v.status,'invalid-or-unproven'); assert.throws(()=>v.cart(62))
})

test('no published projections while a native-order bundle is being released',async t=>{
  const {view:v,ent,send,c}=setup(t)
  const hidden=[]
  c.on('custom_payload',()=>{
    if(v.status==='pending-bundle'){
      assert.throws(()=>v.cart(61)); assert.throws(()=>v.wing(62)); hidden.push(1)
    }
  })
  await send(login(7),delim,cart(ent(CART),61,1),animal(ent('aether:phyg'),62,2),msg(L,0,61),msg(A,0,62,127))
  assert.equal(v.cart(61),undefined); assert.equal(v.wing(62),undefined)
  await send(delim); assert.equal(v.cart(61).opened,true); assert.equal(v.wing(62).wingType,127)
  assert.equal(hidden.length,3)
  await send(delim,msg(A,0,62,1),wire('update_time',{age:[0,1],time:[0,1]}),delim)
  assert.equal(v.status,'unsupported-packet'); assert.throws(()=>v.wing(62))
})

test('refused or misordered login, unaudited bootstrap, invalid channel, stale identity and oversized bundles never establish facts',async t=>{
  const x=setup(t,{reject:true}); await x.send(login(7))
  assert.deepEqual(x.calls,['login']); assert.equal(x.view.status,'login-not-confirmed')
  const y=setup(t); await y.send(keep); assert.deepEqual(y.calls,[]); assert.equal(y.view.status,'missing-physical-login')
  const bootstrap=setup(t); await bootstrap.send(login(7),wire('feature_flags',{features:['minecraft:vanilla']}))
  assert.equal(bootstrap.view.status,'unsupported-packet') // first normal PlayerList packet after Login, NOT blanket-permitted.
  const z=setup(t); await z.send(login(7),custom('fml:play',Buffer.of(1))); assert.equal(z.view.status,'unsupported-channel')
  const b=setup(t); await b.send(login(7),delim,cart(b.ent(CART),61,1),...Array(31).fill(keep))
  assert.equal(b.view.status,'unsupported-bundle-size'); assert.throws(()=>b.view.cart(61))
  const a=setup(t); await a.send(login(7),animal(a.ent('aether:flying_cow'),62,2),msg(A,0,62,-1))
  await a.send(wire('entity_destroy',{entityIds:[62]}),msg(A,0,62,0))
  assert.equal(a.view.status,'invalid-or-unproven'); assert.throws(()=>a.view.wing(62))
})

test('same-dimension respawn invalidates both projections and local effects; an absent or alien grant cannot initialize them',async t=>{
  for (const [props,status] of [[{noOwner:true},'unowned-stream'],[{wrongOwner:true},'invalid-or-unproven']]) {
    const a=setup(t,props); await a.send(login(7)); assert.deepEqual(a.calls,['login','owner'])
    assert.equal(a.view.status,status); assert.throws(()=>a.view.player())
  }
  const {view:v,ent,send,calls,c}=setup(t)
  const spawn=animal(ent('aether:phyg'),62,2), minecart=cart(ent(CART),61,1)
  await send(login(7),minecart,spawn,msg(A,0,62,0),msg(L,0,61),custom(A,player),model)
  const old=v.wing(62); assert.equal(old.wingType,0); assert.equal(v.cart(61).opened,true)
  await send(wire('respawn',{dimension:'minecraft:overworld',worldName:'minecraft:overworld',hashedSeed:[0,0],
    gamemode:0,previousGamemode:255,isDebug:false,isFlat:false,copyMetadata:true,portalCooldown:0}))
  assert.equal(v.wing(62),undefined); assert.equal(v.cart(61),undefined); assert.equal(v.sectionRequest(),undefined); assert.equal(v.player(),undefined)
  await send(minecart,spawn); assert.equal(v.wing(62),undefined); assert.equal(v.cart(61).opened,false)
  assert.notEqual(v.cart(61).level,old.level); assert.deepEqual(calls,['login','owner'])
  c.state='login'; assert.equal(v.status,'phase-changed'); assert.throws(()=>v.cart(61))
})

const dir=process.env.OMNI_PW2_SHARED_WORLD_DIR
test('same-boot original cart and animal bodies share a single compact registry/owner through the pinned parser', {skip:!dir}, async t=>{
  const {view:v,send,calls,ent} = setup(t,{native:dir})
  const lines=file=>readFileSync(join(dir,file),'utf8').trimEnd().split('\n').slice(1).map(s=>s.split('\t'))
  const carts=lines('lootr-cart-native.tsv'), animals=lines('lost-aether-holders.tsv')
  assert.equal(carts.length,10); assert.equal(animals.length,4)
  const ids = new Set([...carts.map(r=>+r[2]), ...animals.map(r=>+r[7])])
  const local = [1,2,3,4,5,6,7,8].find(n=>!ids.has(n))
  await send(login(local))
  for(const [event,channel,sid,u,type,hex] of carts){
    assert.equal(+type,ent(CART))
    const b=Buffer.from(hex,'hex')
    await send(event==='remove' ? Buffer.concat([Buffer.of(0x3e),b]) : Buffer.concat([Buffer.of(0x17),str(channel),b]))
    assert.equal(v.status,'observing'); const state=v.cart(+sid)
    if(event==='remove') assert.equal(state,undefined)
    else {assert.equal(state.uuid,u); assert.equal(state.opened,event==='open')}
  }
  for(const [type,reg,,,,,original,sid,hex] of animals){
    assert.equal(+reg,ent(type)); await send(Buffer.concat([Buffer.of(1),Buffer.from(hex,'hex')]))
    if(original!=='-'){
      const b=Buffer.from(original,'hex'); await send(custom(A,b))
      assert.deepEqual([v.wing(+sid).typeName,v.wing(+sid).wingType],[type,b.readInt8(5)])
    } else assert.equal(v.wing(+sid),undefined)
  }
  assert.equal(v.status,'observing'); assert.deepEqual(calls,['login','owner'])
})
