'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { verifyDisenchantItemOwners: verify } = require('./pw2-disenchant-item-owners')
const FORGE = 'net.minecraftforge.common.extensions.IForgeItem'
const def = [FORGE,FORGE,FORGE,FORGE,'net.minecraft.world.item.Item'].join('\t')
const custom = def.replace(FORGE,'omni.fixture.Custom')
const auth = 'name\tid\na:a\t12\na:b\t13\nb:c\t14\nminecraft:air\t0\nz:unknown\t15\n'
const own = 'name\tid\tclass\tget\tread\tinitCaps\tdamageable\toverrideNbt\n' +
  [['a:a',12,'test.A',def],['a:b',13,'test.A',def],['b:c',14,'test.B',custom],['minecraft:air',0,'test.Air',def],['z:unknown',15,'test.U','?\t?\t?\t?\t?']].map(x=>x.join('\t')+'\n').join('')
const position = Buffer.alloc(8);position.writeBigUInt64BE((1n<<38n) | (0x3ffffffn<<12n) | 192n)
function frame (id, tag) { return Buffer.concat([Buffer.from([2,0,0,0,3,1,id,1]),tag,Buffer.from([0,0]),position]).toString('hex') }
const none = Buffer.from([0])
const marker = Buffer.from('0a000003000e4f6d6e69536861726550726f62650002f45a00','hex')
const sample = 'name\tcase\tstatus\tgate\twireMarker\treadMarker\tmanualEqual\tframeHex\n' +
  [['a:a','untouched','ok',true,false,false,true,frame(12,none)],
    ['a:a','marked','ok',true,true,true,true,frame(12,marker)],
    ['b:c','untouched','ok',false,false,false,true,frame(14,none)],
    ['b:c','marked','blocked:java.lang.UnsupportedOperationException','-','-','-','-','-']].map(x=>x.join('\t')+'\n').join('')
test('native owner census is joined to independent current IDs and only deterministic non-air representatives are checked',()=>{
  const r = verify(own,sample,auth,5)
  assert.deepEqual([r.items,r.itemClasses,r.distinctTuples,r.defaultShareItems,r.compared,r.blocked,r.unknownItems,r.retainedMarkers],[5,4,2,3,3,1,1,1])
  assert.deepEqual(r.groups.map(g=>g.representative),['a:a','b:c'])
})
test('rejects partial owners, inconsistent classes, stale registry/key/vector, lying markers and wrong coordinates',()=>{
  for(const [a,b,c] of [
    [own.replace('?\t?\t?\t?\t?', '?\t?\t?\t?\ta.B'),sample,auth],
    [own.replace('test.B','test.A'),sample,auth], [own,sample,auth.replace('a:a\t12','a:a\t19')],
    [own,sample.replace('a:a\tmarked','a:b\tmarked'),auth],[own,sample.replace('true\ttrue\ttrue\ttrue','true\tfalse\ttrue\ttrue'),auth],
    [own,sample.replace('0002f45a','0002f450'),auth],[own,sample.replace(position.toString('hex'),'0000000000000000'),auth],
    [own,sample.replace(/b:c\tmarked[^\n]*\n/,''),auth]
  ]) assert.throws(()=>verify(a,b,c,5))
})
test('exact original 17,064-item census plus registered table frames',{skip:!process.env.OMNI_PW2_DISENCHANT_ITEM_OWNERS_DIR},()=>{
  const dir=process.env.OMNI_PW2_DISENCHANT_ITEM_OWNERS_DIR
  const read=name=>fs.readFileSync(path.join(dir,name),'utf8')
  const r=verify(read('disenchant-item-owners.tsv'),read('disenchant-share-samples.tsv'),read('item-authority.tsv'))
  assert.equal(r.items,17064); assert.equal(r.itemClasses,1361)
  assert.ok(r.defaultShareItems>=17055 && r.customInitCapsItems>=256 && r.compared>=58)
  assert.equal(r.blocked,0); assert.equal(r.exactManual,r.vectors)
  const limited = ['create:handheld_worldshaper','create:potato_cannon','supplementaries:bubble_blower','supplementaries:flute','supplementaries:slingshot']
  assert.ok(r.unresolvedNames.every(key=>limited.includes(key)))
  for (const key of ['supplementaries:lunch_basket','supplementaries:quiver','unearthed_journey:hide_satchel','unearthed_journey:journey_guide']) {
    assert.ok(r.groups.some(g=>g.representative===key && g.read!==FORGE))
  }
})
