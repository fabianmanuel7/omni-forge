'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { Reader, integer, str } = require('./codecs')
const { makePw2PaintingVariantInstaller, PW2_PAINTING_VARIANT_REGISTRY,
  PW2_PAINTING_VARIANT_MAX_MANIFEST, PW2_PAINTING_VARIANT_MAX_BODIES } = require('./pw2-painting-variant')
const { makePw2EntityDataSerializerInstaller, PW2_ENTITY_DATA_SERIALIZER_REGISTRY,
  PW2_ENTITY_DATA_SERIALIZER_MAX_AUTHORITY, PW2_ENTITY_DATA_SERIALIZER_MAX_MANIFEST,
  PW2_ENTITY_DATA_SERIALIZER_MAX_BODIES } = require('./pw2-entity-data-serializer')

const direction = 'block_factorys_bosses:optional_direction'
const vec = 'block_factorys_bosses:vec3'
const names = [
  'alexscaves:gummy_color', 'alexscaves:optional_vec_3', 'blastfromthepast:frostomper_idle_state',
  'blastfromthepast:speartooth_state', 'blastfromthepast:speartooth_texture', 'blastfromthepast:transitioning_state',
  direction, 'block_factorys_bosses:tentacle_type', vec, 'corpse:item_list', 'create:carriage_data',
  'minecraft:armadillo_state', 'minecraft:copper_golem_state', 'minecraft:dye_color', 'minecraft:weathering_copper_state',
  'mowziesmobs:optional_trade', 'securitycraft:item_stack_list', 'securitycraft:module_states', 'securitycraft:owner',
  'the_bumblezone:cosmic_crystal_state', 'the_bumblezone:queen_pose', 'the_bumblezone:rootmin_pose'
]
const hash = body => createHash('sha256').update(body).digest('hex')
const dataValue = (access, wire, value) => Buffer.concat([Buffer.of(access), integer(wire), value])
const snapshot = names => ({ entries: new Map(names), aliases: new Map(), overrides: new Map(), blocked: [] })

function painting (paintingId = 0) {
  const names = [['minecraft:kebab', paintingId], ...Array.from({ length: 159 },
    (_, i) => ['test:art' + String(i).padStart(3, '0'), i + 1])]
  let rows = 'name\tid\twidth\theight\taccessorId\tserializerId\toffset\tbytes\tsha256\n'
  let start = 0
  const bytes = names.map(([name, id]) => {
    const body = dataValue(13, 24, integer(id))
    rows += [name, id, 16, 16, 13, 24, start, body.length, hash(body)].join('\t') + '\n'
    start += body.length
    return body
  })
  return makePw2PaintingVariantInstaller(Buffer.from(rows), Buffer.concat(bytes))(snapshot(names))
}

function fixture (first = 256) {
  const entries = names.map((name, i) => [name, first + i])
  const frame = snapshot(entries)
  const authority = Buffer.from('name\tid\twireId\n' +
    entries.map(([name, id]) => [name, id, id].join('\t')).join('\n') + '\n')
  let manifest = 'specimen\tserializer\tscope\taccessorId\twireId\tvalue\toffset\tbytes\tsha256\n'
  let start = 0
  const offsets = new Map()
  const vecBody = Buffer.from('3ff4000000000000c004000000000000400e000000000000', 'hex')
  const specs = [
    ['string', 'vanilla:string', 'vanilla', 12, 4, 'PW2 niño', str('PW2 niño')],
    ['painting', 'vanilla:painting', 'vanilla', 13, 24, 'minecraft:kebab', integer(0)],
    ['direction-empty', direction, 'forge', 17, frame.entries.get(direction), '-', Buffer.of(0)],
    ...['down', 'up', 'north', 'south', 'west', 'east'].map((name, i) =>
      ['direction-' + name, direction, 'forge', 17, frame.entries.get(direction), name + ':' + i, Buffer.of(1, i)]),
    ['vec3', vec, 'forge', 18, frame.entries.get(vec), '1.25,-2.5,3.75', vecBody]
  ]
  const bytes = specs.map(([spec, name, scope, access, wire, display, raw]) => {
    const body = dataValue(access, wire, raw)
    manifest += [spec, name, scope, access, wire, display, start, body.length, hash(body)].join('\t') + '\n'
    offsets.set(spec, { start, length: body.length })
    start += body.length
    return body
  })
  return { authority, frame, manifest: Buffer.from(manifest), body: Buffer.concat(bytes), offsets }
}

test('Forge metadata identity remains separate from vanilla IDs, with just 10 reviewed detached values', () => {
  for (const first of [256, 29000]) {
    const { authority, frame, manifest, body } = fixture(first)
    const install = makePw2EntityDataSerializerInstaller(authority, manifest, body)
    authority.fill(0)
    manifest.fill(0)
    body.fill(0)
    const view = install(frame, painting())
    assert.equal(view.registry, PW2_ENTITY_DATA_SERIALIZER_REGISTRY)
    assert.equal(view.count, 22)
    assert.deepEqual(view.getByName(direction), { name: direction, id: first + 6, wireId: first + 6, detachedValuesWitnessed: true })
    assert.equal(view.getByName('minecraft:armadillo_state').detachedValuesWitnessed, false)
    assert.equal(view.getById(4), undefined)
    assert.equal(view.getById(24), undefined)
    assert.equal(view.getById(first + 6), view.getByName(direction))
    assert.equal(view.observations.length, 10)
    assert.deepEqual(view.observations.map(row => row.value),
      ['PW2 niño', { name: 'minecraft:kebab', id: 0, width: 16, height: 16 }, null,
        'down', 'up', 'north', 'south', 'west', 'east', { x: 1.25, y: -2.5, z: 3.75 }])
    assert.equal(view.behaviorApplied, false)
    assert.ok(Object.isFrozen(view.observations[9].value))
    assert.equal(view.decodeMetadata, undefined)
  }
})

test('reject mismatched native renderer-free evidence, unknown packet values and stale or vanilla-mapped authority', () => {
  const { authority, frame, manifest, body, offsets } = fixture()
  const p = painting()
  const replace = (b, old, value) => Buffer.from(b.toString().replace(old, value))
  const run = (a = authority, m = manifest, b = body, f = frame, view = p) =>
    makePw2EntityDataSerializerInstaller(a, m, b)(f, view)
  assert.throws(() => run(replace(authority, '\t256\t256', '\t24\t24')), /Forge ID/)
  assert.throws(() => run(replace(authority, '\t256\t256', '\t256\t257')), /wire IDs/)
  assert.throws(() => run(replace(authority, '\t257\t257', '\t256\t256')), /Duplicate/)
  assert.throws(() => run(replace(authority, 'alexscaves:gummy_color', 'alexscaves:unknown')), /stock names/)
  assert.throws(() => run(undefined, undefined, undefined, fixture(300).frame), /snapshot differs/)
  const aliased = { ...frame, aliases: new Map([['fixture:alias', direction]]) }
  assert.throws(() => run(undefined, undefined, undefined, aliased), /remapping/)
  assert.throws(() => run(undefined, undefined, undefined, undefined, null), /painting registry/)
  assert.throws(() => run(undefined, undefined, undefined, undefined, painting(300)), /specimen/)
  assert.throws(() => run(undefined, replace(manifest, 'north:2', 'north:3')), /specimen manifest/)
  assert.throws(() => run(undefined, replace(manifest, 'PW2 niño', 'PW2 nino')), /specimen manifest/)
  assert.throws(() => run(undefined, Buffer.concat([Buffer.from('\uFEFF'), manifest])), /table.*header/)
  assert.throws(() => run(undefined, undefined, Buffer.concat([body, Buffer.of(0)])), /trailing/)
  const down = offsets.get('direction-down')
  const altered = Buffer.from(body)
  altered[down.start + down.length - 2] = 2
  const stale = hash(body.subarray(down.start, down.start + down.length))
  const forged = hash(altered.subarray(down.start, down.start + down.length))
  assert.throws(() => run(undefined, replace(manifest, stale, forged), altered), /does not reproduce stock wire bytes/)
})

function sampleFile (root, file, limit) {
  const path = join(root, file)
  const s = statSync(path)
  assert.ok(s.isFile() && s.size > 0 && s.size <= limit, file)
  return readFileSync(path)
}

const capture = process.env.OMNI_PW2_ENTITY_DATA_SERIALIZER_DIR
test('native stock frame #23 matches 22 Forge metadata serializers and 10 detached values without PLAY', { skip: !capture }, () => {
  const { readSnapshot } = require('./fml3')
  function native (index, registry) {
    const r = new Reader(sampleFile(capture, 'forge-registry-' + index + '.bin', 1024 * 1024))
    assert.equal(r.byte(), 3)
    assert.equal(r.resource(), registry)
    assert.equal(r.bool(), true)
    return readSnapshot(r)
  }
  const painting = makePw2PaintingVariantInstaller(
    sampleFile(capture, 'pw2-painting-variants.tsv', PW2_PAINTING_VARIANT_MAX_MANIFEST),
    sampleFile(capture, 'pw2-painting-variant-data.bin', PW2_PAINTING_VARIANT_MAX_BODIES)
  )(native(20, PW2_PAINTING_VARIANT_REGISTRY))
  const registry = native(23, PW2_ENTITY_DATA_SERIALIZER_REGISTRY)
  const view = makePw2EntityDataSerializerInstaller(
    sampleFile(capture, 'pw2-entity-serializer-authority.tsv', PW2_ENTITY_DATA_SERIALIZER_MAX_AUTHORITY),
    sampleFile(capture, 'pw2-entity-serializer-samples.tsv', PW2_ENTITY_DATA_SERIALIZER_MAX_MANIFEST),
    sampleFile(capture, 'pw2-entity-serializer-data.bin', PW2_ENTITY_DATA_SERIALIZER_MAX_BODIES)
  )(registry, painting)
  assert.equal(view.count, 22)
  assert.equal(view.observations.length, 10)
  assert.equal(view.observations[1].value, painting.getByName('minecraft:kebab'))
  assert.equal(view.getByName(vec).wireId, registry.entries.get(vec))
})
