'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { Reader, integer } = require('./codecs')
const { makePw2PaintingVariantInstaller, PW2_PAINTING_VARIANT_REGISTRY, PW2_PAINTING_VARIANT_COUNT,
  PW2_PAINTING_VARIANT_MAX_MANIFEST, PW2_PAINTING_VARIANT_MAX_BODIES } = require('./pw2-painting-variant')

const kebab = 'minecraft:kebab'
const expected = 'name\tid\twidth\theight\taccessorId\tserializerId\toffset\tbytes\tsha256\n'
const hash = body => createHash('sha256').update(body).digest('hex')
const datum = (id, accessor = 13, serializer = 24) => Buffer.concat([Buffer.of(accessor), integer(serializer), integer(id)])

function fixture () {
  const data = [[kebab, 0, 16, 16], ...Array.from({ length: PW2_PAINTING_VARIANT_COUNT - 1 },
    (_, i) => ['test:p' + String(i).padStart(3, '0'), i + 100, 16 + i % 16, 32 + i % 32])]
  let tsv = expected
  let offset = 0
  const bodies = Buffer.concat(data.map(r => {
    const body = datum(r[1])
    tsv += [...r, 13, 24, offset, body.length, hash(body)].join('\t') + '\n'
    offset += body.length
    return body
  }))
  const snapshot = { entries: new Map(data.map(([name, id]) => [name, id])),
    aliases: new Map(), overrides: new Map(), blocked: [] }
  return { manifest: Buffer.from(tsv), bodies, snapshot }
}

test('painting authority installs every observed name, ID and dimension with strictly detached DataValues', () => {
  const { manifest, bodies, snapshot } = fixture()
  const install = makePw2PaintingVariantInstaller(manifest, bodies)
  const view = install(snapshot)
  manifest.fill(0)
  bodies.fill(0)
  snapshot.entries.clear()
  assert.equal(view.registry, PW2_PAINTING_VARIANT_REGISTRY)
  assert.equal(view.count, 160)
  assert.equal(view.behaviorApplied, false)
  const variant = view.decodeDataValue(datum(0))
  assert.deepEqual(variant, { name: kebab, id: 0, width: 16, height: 16 })
  assert.equal(variant, view.getByName(kebab))
  assert.ok(Object.isFrozen(variant))
  assert.deepEqual(view.encodeDataValue(variant), datum(0))
  assert.equal(view.decodeDataValue(datum(258)), view.getById(258))
  assert.deepEqual(view.getById(258), { name: 'test:p158', id: 258, width: 30, height: 62 })
  assert.throws(() => view.encodeDataValue({ ...variant }), /registry member/)
  for (const [input, pattern] of [
    [datum(1), /Unassigned/], [datum(0, 0xff), /accessor/], [datum(0, 13, 25), /serializer/],
    [Buffer.from([13, 24, 128, 0]), /VarInt/], [Buffer.from([13, 24, 128]), /end of packet/],
    [Buffer.from([13, 24, 0, 0]), /trailing/], [Buffer.alloc(8), /oversized/]
  ]) assert.throws(() => view.decodeDataValue(input), pattern)
})

test('painting authority rejects stale/missing/aliased frames and misleading dimensions, offsets or samples', () => {
  const { manifest, bodies, snapshot } = fixture()
  const install = makePw2PaintingVariantInstaller(manifest, bodies)
  const last = 'test:p158'
  snapshot.entries.set(last, 5000)
  assert.throws(() => install(snapshot), /differs from native/)
  snapshot.entries.set(last, 258)
  snapshot.entries.delete(last)
  assert.throws(() => install(snapshot), /layout/)
  snapshot.entries.set(last, 258)
  snapshot.aliases.set('test:alias', last)
  assert.throws(() => install(snapshot), /remapping/)
  const replace = (before, after) => Buffer.from(manifest.toString().replace(before, after))
  for (const [bad, pattern] of [
    [manifest.subarray(0, -1), /header/],
    [replace(kebab, 'x:upperCase'), /row/],
    [replace(kebab, 'test:p000'), /row/],
    [replace(kebab + '\t0\t16', kebab + '\t0\t15'), /anchor/],
    [replace(kebab + '\t0\t16', kebab + '\t0\t00'), /width/],
    [replace(kebab + '\t0\t16', kebab + '\t0\t65'), /width/],
    [replace('test:p000\t100', 'test:p000\t0'), /Duplicate/],
    [replace('\t13\t24\t3\t3', '\t13\t24\t2\t3'), /row/],
    [replace('\t13\t24\t3\t3', '\t013\t24\t3\t3'), /row/],
    [replace('\t13\t24\t3\t3', '\t13\t24\t3\t9'), /length/],
    [replace('\t13\t24\t3\t3', '\t13\t24\t3\t4'), /DataValue/]
  ]) assert.throws(() => makePw2PaintingVariantInstaller(bad, bodies), pattern)
  const sameLengthWrongValue = Buffer.from(bodies)
  sameLengthWrongValue[2] = 1
  assert.throws(() => makePw2PaintingVariantInstaller(
    replace(hash(datum(0)), hash(datum(1))), sameLengthWrongValue), /DataValue/)
  assert.throws(() => makePw2PaintingVariantInstaller(manifest, bodies.subarray(0, -1)), /truncated/)
  assert.throws(() => makePw2PaintingVariantInstaller(manifest, Buffer.concat([bodies, Buffer.of(0)])), /trailing/)
})

function sampleFile (root, file, limit) {
  const path = join(root, file)
  const s = statSync(path)
  assert.ok(s.isFile() && s.size > 0 && s.size <= limit, file)
  return readFileSync(path)
}

const capture = process.env.OMNI_PW2_PAINTING_VARIANT_DIR
test('native PW2 frame #20 matches all 160 Forge/BuiltIn painting variants and detached DataValue specimens', { skip: !capture }, () => {
  const { readSnapshot } = require('./fml3')
  const manifest = sampleFile(capture, 'pw2-painting-variants.tsv', PW2_PAINTING_VARIANT_MAX_MANIFEST)
  const bodies = sampleFile(capture, 'pw2-painting-variant-data.bin', PW2_PAINTING_VARIANT_MAX_BODIES)
  const r = new Reader(sampleFile(capture, 'forge-registry-20.bin', 1024 * 1024))
  assert.equal(r.byte(), 3)
  assert.equal(r.resource(), PW2_PAINTING_VARIANT_REGISTRY)
  assert.equal(r.bool(), true)
  const snapshot = readSnapshot(r)
  const view = makePw2PaintingVariantInstaller(manifest, bodies)(snapshot)
  assert.equal(view.count, 160)
  assert.equal(view.getByName(kebab).width, 16)
  assert.equal(view.getByName(kebab).height, 16)
  let mods = 0
  for (const [name, id] of snapshot.entries) {
    const row = view.getByName(name)
    assert.equal(row.id, id)
    assert.equal(view.decodeDataValue(view.encodeDataValue(row)), row)
    if (!name.startsWith('minecraft:')) mods++
  }
  assert.ok(mods > 0)
})
