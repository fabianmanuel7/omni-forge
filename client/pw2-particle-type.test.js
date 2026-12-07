'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer } = require('./codecs')
const {
  PW2_PARTICLE_TYPE_AUTHORITY_MAX: AUTH_MAX,
  PW2_PARTICLE_TYPE_BODY_MAX: BODY_MAX,
  PW2_PARTICLE_TYPE_COUNT: COUNT,
  PW2_PARTICLE_TYPE_REGISTRY: REGISTRY,
  PW2_PARTICLE_TYPE_SAMPLE_FILES: FILES,
  PW2_PARTICLE_TYPE_SAMPLES_MAX: SAMPLES_MAX,
  makePw2ParticleTypeWitness: witness,
  isPw2ParticleTypeWitness: isWitness
} = require('./pw2-particle-type')

const CAPTURE = process.env.OMNI_PW2_PARTICLE_TYPE_DIR
const NAMES = ['minecraft:flame', 'minecraft:dust', 'create:air_flow']
const OPTION_HEX = ['', '3e8000003f0000003f40000040000000', 'ffffffff0000004000000401']
const TYPES = [2, 127, 0x7fffffff]
const HEADER_HEX = '013ff40000000000004004000000000000c00e0000000000003e000000be8000003f0000003f60000000000003'
const EXPECTED_HEADER = {
  longDistance: true, x: 1.25, y: 2.5, z: -3.75, offsetX: 0.125,
  offsetY: -0.25, offsetZ: 0.5, maxSpeed: 0.875, count: 3
}
const EXPECTED_OPTIONS = [
  null, { red: 0.25, green: 0.5, blue: 0.75, scale: 2 }, { x: -1, y: 64, z: 1025 }
]

function evidence (change = (_, body) => body) {
  const entries = new Map([
    ...NAMES.map((n, i) => [n, TYPES[i]]),
    ...Array.from({ length: COUNT - NAMES.length }, (_, i) => ['testmod:particle_' + i, i + 128])
  ].sort((a, b) => a[1] - b[1]))
  const contents = ['file\tname\tid\toptionBytes\tbodyBytes']
  const bodies = {}
  for (const [i, file] of FILES.entries()) {
    const options = Buffer.from(OPTION_HEX[i], 'hex')
    const body = Buffer.concat([integer(TYPES[i]), Buffer.from(HEADER_HEX, 'hex'), options])
    bodies[file] = change(i, body)
    contents.push([file, NAMES[i], TYPES[i], options.length, bodies[file].length].join('\t'))
  }
  return {
    snapshot: { entries, aliases: new Map(), overrides: new Map(), blocked: [] },
    authority: Buffer.from([...entries].map(([name, id]) => id + '\t' + name + '\n').join('')),
    manifest: Buffer.from(contents.join('\n') + '\n'),
    bodies
  }
}
const prove = e => witness(e.snapshot, e.authority, e.manifest, e.bodies)

test('particle proof keeps all identities but verifies only three detached native option shapes', () => {
  const e = evidence()
  const view = prove(e)
  assert.ok(isWitness(view) && !isWitness({ ...view }) && Object.isFrozen(view))
  assert.equal(view.count, COUNT)
  assert.equal(view.registry, REGISTRY)
  assert.equal(view.behaviorApplied, false)
  assert.equal(view.getByName('testmod:particle_0'), view.getById(128))
  assert.equal(view.getById('128'), undefined)
  assert.equal(view.getByName('testmod:unknown'), undefined)
  assert.equal(view.observations.length, 3)
  assert.ok(Object.isFrozen(view.observations))
  for (const [i, row] of view.observations.entries()) {
    assert.equal(row.type, view.getByName(NAMES[i]))
    assert.equal(row.type, view.getById(TYPES[i]))
    assert.equal(row.file, FILES[i])
    assert.equal(row.optionLength, OPTION_HEX[i].length / 2)
    assert.deepEqual(row.options, EXPECTED_OPTIONS[i])
    assert.ok(Object.isFrozen(row) && Object.isFrozen(row.type) && Object.isFrozen(row.options))
    assert.match(row.sha256, /^[0-9a-f]{64}$/)
    assert.deepEqual(Object.fromEntries(Object.keys(EXPECTED_HEADER).map(k => [k, row[k]])), EXPECTED_HEADER)
  }
  e.snapshot.entries.clear(); e.authority.fill(0); e.manifest.fill(0); e.bodies[FILES[0]].fill(0)
  assert.equal(view.getByName(NAMES[0]), view.observations[0].type)
})

test('particle authority fails closed for forged rows, stale IDs, or any remapping', () => {
  const e = evidence()
  for (const authority of [
    Buffer.alloc(AUTH_MAX + 1), e.authority.subarray(0, -1),
    Buffer.from(e.authority.toString().replace('127\t', '0127\t')),
    Buffer.from(e.authority.toString().replace('127\t', '2\t')),
    Buffer.from(e.authority.toString().replace('testmod:particle_0', 'testmod:particle_1')),
    Buffer.from(e.authority.toString().replace('testmod:particle_0', 'testmod:PossiblyBad'))
  ]) assert.throws(() => prove({ ...e, authority }), /PW2 particle type/)
  for (const patch of [
    { entries: new Map([...e.snapshot.entries].map(([n, id]) => [n, id - 1])) },
    { aliases: new Map([['testmod:alternate', NAMES[0]]]) },
    { overrides: new Map([[NAMES[0], 'testmod']]) },
    { blocked: [2] }
  ]) assert.throws(() => prove({ ...e, snapshot: { ...e.snapshot, ...patch } }), /PW2 particle type/)
})

test('particle witness cannot substitute unaudited, missing, malformed or changed specimens', () => {
  const e = evidence()
  assert.throws(() => prove({ ...e, manifest: Buffer.alloc(SAMPLES_MAX + 1) }), /samples size/)
  assert.throws(() => prove({ ...e, manifest: Buffer.from(e.manifest.toString().replace('minecraft:flame', 'testmod:particle_0')) }), /identity/)
  assert.throws(() => prove({ ...e, manifest: Buffer.from(e.manifest.toString().replace('\t127\t16', '\t127\t15')) }), /native ID/)
  assert.throws(() => prove({ ...e, bodies: { ...e.bodies, 'invented.bin': Buffer.of(0) } }), /specimen set/)
  const reject = (index, mutate, regex) =>
    assert.throws(() => prove(evidence((i, body) => i === index ? mutate(body) : body)), regex)
  reject(0, body => Buffer.concat([integer(128), body.subarray(1)]), /Unmapped/)
  reject(0, body => Buffer.concat([integer(127), body.subarray(1)]), /registry ID/)
  reject(0, body => Buffer.concat([Buffer.of(0x82, 0), body.subarray(1)]), /VarInt/)
  reject(1, body => Buffer.concat([body, Buffer.of(0)]), /trailing/)
  reject(2, body => body.subarray(0, -1), /end of packet/)
  reject(0, () => Buffer.alloc(BODY_MAX + 1), /body size/)
  reject(1, body => Buffer.concat([body.subarray(0, -4), Buffer.from('7fc00000', 'hex')]), /Non-finite/)
  reject(1, body => Buffer.concat([body.subarray(0, -4), Buffer.from('3f800000', 'hex')]), /semantics/)
  reject(0, body => Buffer.concat([body.subarray(0, -1), Buffer.of(4)]), /semantics/)
})

test('same-boot Forge particle snapshot and original flame, dust, Create airflow writer/reader', { skip: !CAPTURE }, () => {
  const read = (file, max) => {
    const path = join(CAPTURE, file)
    const stat = statSync(path)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, file)
    const contents = readFileSync(path)
    assert.equal(contents.length, stat.size)
    return contents
  }
  const { readSnapshot } = require('./fml3')
  const r = new Reader(read('forge-registry-18.bin', AUTH_MAX))
  assert.equal(r.count(255), 3)
  assert.equal(r.resource(), REGISTRY)
  assert.equal(r.bool(), true)
  const snapshot = readSnapshot(r)
  r.finish()
  const got = witness(snapshot, read('particle-type-authority.tsv', AUTH_MAX),
    read('particle-type-samples.tsv', SAMPLES_MAX), Object.fromEntries(FILES.map(file => [file, read(file, BODY_MAX)])))
  assert.equal(got.count, COUNT)
  assert.deepEqual(got.observations.map(({ type, options }) => [type.name, options]),
    NAMES.map((name, i) => [name, EXPECTED_OPTIONS[i]]))
})
