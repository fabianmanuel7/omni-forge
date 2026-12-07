'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer, str } = require('./codecs')
const {
  PW2_THROWABLE_TYPE_REGISTRY: REGISTRY,
  PW2_THROWABLE_TYPE_COUNT: COUNT,
  PW2_THROWABLE_TYPE_NAMES: NAMES,
  PW2_THROWABLE_TYPE_AUTHORITY_MAX: AUTH_MAX,
  PW2_THROWABLE_TYPE_SAMPLES_MAX: SAMPLES_MAX,
  PW2_THROWABLE_TYPE_PACK_BYTES: PACK_BYTES,
  makePw2ThrowableTypeWitness: witness,
  isPw2ThrowableTypeWitness: isWitness
} = require('./pw2-throwable-type')

const SOURCE = process.env.OMNI_PW2_THROWABLE_TYPE_DIR
const ASSETS = [
  ['c4', 'sticky'], ['flash_grenade', 'stun'], ['m67', 'explode'], ['molotov', 'effect_cloud'],
  ['rgn', 'explode'], ['smoke_grenade', 'smoke']
].map(pair => pair.map(name => 'lrtactical:' + name))
const CONTENT_SHA = '19c82757ac91936c80c9e5ac353d00f17d153041d78ea48561d59833ba1662b8'
const makeSnapshot = () => ({
  entries: new Map(NAMES.map((name, i) => [name, i * 11])),
  aliases: new Map(), overrides: new Map(), blocked: []
})
const makeAuthority = entries => Buffer.from([...entries].map(([name, id]) => id + '\t' + name + '\n').join(''))
const manifest = Buffer.from('asset\ttype\n' + ASSETS.map(pair => pair.join('\t')).join('\n') + '\n')
const group = (id, rows) => Buffer.concat([integer(id), integer(rows.length),
  ...rows.flatMap(([name, content]) => [str(name), integer(content.length), content])])
const frame = groups => Buffer.concat([Buffer.of(1, 3), ...groups.map(([id, rows]) => group(id, rows))])

function synthetic (change = () => {}) {
  const groups = [
    [0, Array.from({ length: 10 }, (_, i) => ['testmod:case_' + i, Buffer.from('{}')])],
    [1, ASSETS.map(([asset, type]) => [asset, Buffer.from(JSON.stringify({ type }))])],
    [2, Array.from({ length: 3 }, (_, i) => ['testmod:more_' + i, Buffer.from('{}')])]
  ]
  change(groups)
  const remaining = PACK_BYTES - frame(groups).length
  for (let prefix = 0; prefix < 4; prefix++) {
    groups[0][1][0][1] = Buffer.alloc(2 + remaining - prefix, ' ')
    const body = frame(groups)
    if (body.length === PACK_BYTES) return body
  }
  throw new Error('test does not produce a padded synthetic body')
}

test('throwable authority and exact asset index fail closed even for a complete-looking synthetic pack', () => {
  const snapshot = makeSnapshot()
  const authority = makeAuthority(snapshot.entries)
  const packet = synthetic()
  assert.equal(isWitness({ registry: REGISTRY }), false)
  assert.throws(() => witness(snapshot, authority, manifest, packet), /content fingerprint/)
  for (const source of [
    Buffer.alloc(AUTH_MAX + 1), authority.subarray(0, -1),
    Buffer.from(authority.toString().replace('11\t', '011\t')),
    Buffer.from(authority.toString().replace('11\t', '0\t')),
    Buffer.from(authority.toString().replace(NAMES[1], 'custom:unobserved'))
  ]) assert.throws(() => witness(snapshot, source, manifest, packet), /throwable type/)
  for (const patch of [
    { aliases: new Map([['testmod:alias', NAMES[0]]]) },
    { overrides: new Map([[NAMES[0], 'testmod']]) },
    { blocked: [0] },
    { entries: new Map([...snapshot.entries].map(([name, id]) => [name, id + 1])) }
  ]) assert.throws(() => witness({ ...snapshot, ...patch }, authority, manifest, packet), /throwable type/)
  for (const native of [
    Buffer.alloc(SAMPLES_MAX + 1),
    manifest.subarray(0, -1),
    Buffer.from(manifest.toString().replace(ASSETS[0][1], ASSETS[1][1]))
  ]) assert.throws(() => witness(snapshot, authority, native, packet), /native asset/)
})

test('whole throwable PackSync refuses malformed frames, wrong discriminator, groups and resources', () => {
  const snapshot = makeSnapshot()
  const authority = makeAuthority(snapshot.entries)
  const verify = body => witness(snapshot, authority, manifest, body)
  const packet = synthetic()
  assert.throws(() => verify(packet.subarray(0, -1)), /size/)
  assert.throws(() => verify(Buffer.concat([Buffer.of(2), packet.subarray(1)])), /discriminator/)
  assert.throws(() => verify(synthetic(groups => { groups[1][0] = 0 })), /group/)
  assert.throws(() => verify(synthetic(groups => { groups[1][1].pop() })), /census/)
  assert.throws(() => verify(synthetic(groups => { groups[1][1][1][0] = '\ufeffextra:asset' })), /asset resource/)
  assert.throws(() => verify(synthetic(groups => { groups[1][1][1][0] = groups[1][1][0][0] })), /duplicate asset/)
})

test('stock Forge names, six original index object references, and the detached registered PackSync', { skip: !SOURCE }, () => {
  const read = (file, max) => {
    const path = join(SOURCE, file)
    const stat = statSync(path)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, file)
    const body = readFileSync(path)
    assert.equal(body.length, stat.size)
    return body
  }
  const { readSnapshot } = require('./fml3')
  const r = new Reader(read('forge-registry-25.bin', AUTH_MAX))
  assert.equal(r.count(255), 3)
  assert.equal(r.resource(), REGISTRY)
  assert.equal(r.bool(), true)
  const snapshot = readSnapshot(r)
  r.finish()
  const authority = read('throwable-type-authority.tsv', AUTH_MAX)
  const samples = read('throwable-type-samples.tsv', SAMPLES_MAX)
  const wire = read('throwable-type-pack-sync.bin', PACK_BYTES)
  const prove = packet => witness(snapshot, authority, samples, packet)
  const got = prove(wire)
  assert.ok(Object.isFrozen(got) && isWitness(got))
  assert.equal(got.registry, REGISTRY)
  assert.equal(got.count, COUNT)
  assert.equal(got.behaviorApplied, false)
  assert.ok(Object.isFrozen(got.assets))
  assert.deepEqual(got.assets.map(({ asset, type }) => [asset, type.name]), ASSETS)
  assert.deepEqual(got.sync, { groupCount: 3, entryCount: 19, byteLength: PACK_BYTES, contentSha256: CONTENT_SHA })
  assert.equal(got.getTypeForAsset('testmod:absent'), undefined)
  for (const { asset, type } of got.assets) {
    assert.equal(got.getTypeForAsset(asset), got.getByName(type.name))
    assert.equal(got.getById(type.id), type)
  }
  const reader = new Reader(wire)
  assert.equal(reader.byte(), 1)
  const groups = reader.list(p => [p.count(2), p.list(q => [q.resource(), q.bytes(PACK_BYTES)], 64)], 3)
  reader.finish()
  groups.reverse().forEach(([, entries]) => entries.reverse())
  const observe = packet => prove(packet).assets
  assert.deepEqual(observe(frame(groups)), got.assets)
  const change = groups.find(([id]) => id === 0)[1][0]
  change[1] = Buffer.from(change[1])
  change[1][0] ^= 1
  assert.throws(() => observe(frame(groups)), /content fingerprint/)
  authority.fill(0); samples.fill(0); wire.fill(0); snapshot.entries.clear()
  assert.equal(got.getTypeForAsset(ASSETS[0][0]).name, ASSETS[0][1])
})
