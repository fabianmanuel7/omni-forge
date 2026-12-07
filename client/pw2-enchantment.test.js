'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader } = require('./codecs')
const {
  PW2_ENCHANTMENT_REGISTRY: REGISTRY,
  PW2_ENCHANTMENT_COUNT: COUNT,
  PW2_ENCHANTMENT_AUTHORITY_MAX: AUTH_MAX,
  PW2_ENCHANTMENT_SAMPLES_MAX: SAMPLES_MAX,
  PW2_ENCHANTMENT_BODY_MAX: BODY_MAX,
  PW2_ENCHANTMENT_SAMPLE_FILES: FILES,
  decodePw2DetachedEnchantmentSpecimen: decode,
  makePw2EnchantmentWitness: witness,
  isPw2EnchantmentWitness: isWitness
} = require('./pw2-enchantment')

const SOURCE = process.env.OMNI_PW2_ENCHANTMENT_DIR
const OBSERVED = Object.freeze([['minecraft:aqua_affinity', 1], ['create:capacity', 2]])
const compound = Buffer.of(10, 0, 0)
const end = Buffer.of(0)
const encodeAscii = text => Buffer.concat([Buffer.of(0, text.length), Buffer.from(text, 'ascii')])
const nameField = value => Buffer.concat([Buffer.of(8), encodeAscii('id'), encodeAscii(value)])
const levelField = value => Buffer.concat([Buffer.of(2), encodeAscii('lvl'), Buffer.of(0, value & 255)])
const scalar = (name, level, reverse = false) => {
  const fields = [nameField(name), levelField(level)]
  return Buffer.concat([compound, ...(reverse ? fields.reverse() : fields), end])
}

test('detached stock enchantment NBT strictly reads two scalar fields and their canonical values', () => {
  for (const [i, [name, level]] of OBSERVED.entries()) {
    for (const reverse of [false, true]) {
      const body = scalar(name, level, reverse)
      const decoded = decode(FILES[i], body)
      assert.ok(Object.isFrozen(decoded))
      assert.equal(decoded.name, name)
      assert.equal(decoded.level, level)
      assert.equal(decoded.byteLength, 19 + name.length)
      assert.match(decoded.sha256, /^[0-9a-f]{64}$/)
      body.fill(255)
      assert.equal(decoded.name, name)
    }
  }
})

test('detached enchantment NBT refuses unsupported roots, types, duplicates, values and extra data', () => {
  const [name, level] = OBSERVED[0]
  const input = scalar(name, level)
  const enchantment = FILES[0]
  const malformed = [
    [Buffer.alloc(BODY_MAX + 1), /body size/],
    [Buffer.concat([Buffer.of(3), input.subarray(1)]), /compound root/],
    [Buffer.concat([Buffer.of(10, 0, 1), input.subarray(3)]), /compound root/],
    [Buffer.concat([compound, Buffer.of(9), input.subarray(4)]), /unproved scalar/],
    [Buffer.concat([compound, nameField(name), nameField(name), end]), /duplicate field/],
    [Buffer.concat([compound, levelField(level), levelField(level), end]), /duplicate field/],
    [Buffer.concat([compound, levelField(level), Buffer.of(8, 0, 0), end]), /string size/],
    [scalar('minecraft:depth_strider', level), /identity/],
    [scalar(name, 0), /level/],
    [scalar(name, 127), /level/],
    [Buffer.concat([input, end]), /trailing/],
    [Buffer.concat([input.subarray(0, -1), Buffer.of(1)]), /compound required/],
    [input.subarray(0, -1), /Unexpected end/]
  ]
  for (const [body, error] of malformed) assert.throws(() => decode(enchantment, body), error)
  assert.throws(() => decode(FILES[1], input), /identity/)
  assert.throws(() => decode('extra.bin', input), /unknown specimen/)
})

test('an invented exactly sized table cannot offer the stock enchantment witness', () => {
  const entries = new Map([...OBSERVED.map(([name], i) => [name, i]),
    ...Array.from({ length: COUNT - OBSERVED.length }, (_, i) => ['testmod:enchantment_' + i, 10 + i])])
  const snapshot = { entries, aliases: new Map(), overrides: new Map(), blocked: [] }
  const authority = Buffer.from([...entries].map(([name, id]) => id + '\t' + name + '\n').join(''))
  assert.equal(isWitness({ registry: REGISTRY }), false)
  assert.throws(() => witness(snapshot, authority, null, null), /stock name-set fingerprint/)
  assert.throws(() => witness(snapshot, Buffer.alloc(AUTH_MAX + 1), null, null), /authority size/)
  assert.throws(() => witness(snapshot, authority.subarray(0, -1), null, null), /final newline/)
  assert.throws(() => witness({ ...snapshot, blocked: [10] }, authority, null, null), /without remaps/)
  assert.throws(() => witness({ ...snapshot, overrides: new Map([OBSERVED[0]]) }, authority, null, null), /without remaps/)
})

test('exact Forge snapshot and original vanilla/Create EnchantmentHelper compound writes from the same boot', { skip: !SOURCE }, () => {
  const read = (file, max) => {
    const path = join(SOURCE, file)
    const stat = statSync(path)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, file)
    const body = readFileSync(path)
    assert.equal(body.length, stat.size)
    return body
  }
  const { readSnapshot } = require('./fml3')
  const r = new Reader(read('forge-registry-27.bin', AUTH_MAX))
  assert.equal(r.count(255), 3)
  assert.equal(r.resource(), REGISTRY)
  assert.equal(r.bool(), true)
  const snapshot = readSnapshot(r)
  r.finish()
  const authority = read('enchantment-authority.tsv', AUTH_MAX)
  const manifest = read('enchantment-samples.tsv', SAMPLES_MAX)
  const bodies = Object.fromEntries(FILES.map(file => [file, read(file, BODY_MAX)]))
  const result = witness(snapshot, authority, manifest, bodies)
  assert.ok(Object.isFrozen(result) && isWitness(result) && !isWitness({ ...result }))
  assert.equal(result.registry, REGISTRY)
  assert.equal(result.count, COUNT)
  assert.equal(result.behaviorApplied, false)
  assert.ok(Object.isFrozen(result.observations))
  assert.deepEqual(result.observations.map(({ name, level }) => [name, level]), OBSERVED)
  for (const row of result.observations) {
    assert.equal(row.type, result.getByName(row.name))
    assert.equal(row.type, result.getById(row.type.id))
    assert.equal(row.byteLength, 19 + row.name.length)
  }
  const stale = new Map(snapshot.entries)
  stale.set(OBSERVED[0][0], snapshot.entries.get(OBSERVED[0][0]) + 1000)
  assert.throws(() => witness({ ...snapshot, entries: stale }, authority, manifest, bodies), /differs/)
  const wrong = { ...bodies, [FILES[0]]: bodies[FILES[1]] }
  assert.throws(() => witness(snapshot, authority, manifest, wrong), /identity|level/)
  assert.throws(() => witness(snapshot, authority, Buffer.alloc(SAMPLES_MAX + 1), bodies), /samples size/)
  assert.throws(() => witness(snapshot, authority,
    Buffer.from(manifest.toString().replace(OBSERVED[1][0] + '\t', OBSERVED[0][0] + '\t')), bodies), /specimen identity/)
})
