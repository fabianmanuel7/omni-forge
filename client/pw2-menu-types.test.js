'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer, str } = require('./codecs')
const {
  PW2_MENU_REGISTRY: REGISTRY, PW2_MENU_COUNT: COUNT, PW2_MENU_AUTHORITY_MAX: AUTH_MAX,
  PW2_MENU_SAMPLES_MAX: SAMPLES_MAX, makePw2MenuTypeInstaller: installer, verifyPw2NativeMenuTypes: verify
} = require('./pw2-menu-types')

const SOURCE = process.env.OMNI_PW2_MENU_TYPES_DIR
const VANILLA = 'minecraft:generic_9x1'
const TWILIGHT = 'twilightforest:uncrafting'
const TITLES = {
  [VANILLA]: ['translate', 'container.chest'],
  [TWILIGHT]: ['translate', 'container.twilightforest.uncrafting_table']
}
const NAMES = [VANILLA, TWILIGHT, ...Array.from({ length: 255 }, (_, i) => 'testmod:table_' + String(i).padStart(3, '0'))].sort()
const ids = () => new Map(NAMES.map((name, i) => [name, 4000 - (i * 13)]))
const snapshot = entries => ({ entries, aliases: new Map(), overrides: new Map(), blocked: [] })
const authority = entries => Buffer.from('name\tid\n' + [...entries].map(x => x.join('\t')).join('\n') + '\n')
const digest = body => createHash('sha256').update(body).digest('hex')
const packet = (container, id, title) => Buffer.concat([integer(container), integer(id), str(title)])

function bodyFor (name, id, i) {
  const [kind, title] = TITLES[name] ?? ['text', 'PW2']
  return packet(1 + i % 127, id, JSON.stringify({ [kind]: title }))
}

function samples (entries = ids(), mutate) {
  const out = Object.create(null)
  const bodies = []
  const rows = [...entries].map(([name, id], i) => {
    const [kind, title] = TITLES[name] ?? ['text', 'PW2']
    const body = mutate?.(name, id, i) ?? bodyFor(name, id, i)
    out[name] = body
    bodies.push(body)
    return [name, 1 + i % 127, kind, title, body.length, digest(body)].join('\t')
  })
  return {
    out,
    bodies: Buffer.concat(bodies),
    manifest: Buffer.from('name\tcontainerId\ttitleKind\ttitle\tbytes\tsha256\n' + rows.join('\n') + '\n')
  }
}

test('PW2 menu witness installs immutable type identities, not mutable snapshots', () => {
  const entries = ids()
  const table = authority(entries)
  const install = installer(table)
  table.fill(0)
  const view = install(snapshot(entries))
  assert.ok(Object.isFrozen(view))
  assert.equal(view.registry, REGISTRY)
  assert.equal(view.count, COUNT)
  const id = entries.get(VANILLA)
  const type = view.getByName(VANILLA)
  assert.ok(Object.isFrozen(type))
  assert.deepEqual(type, { name: VANILLA, id })
  assert.equal(view.getById(id), type)
  assert.equal(view.getById(String(id)), undefined)
  assert.equal(view.getByName('minecraft:unknown'), undefined)
  entries.clear()
  assert.equal(view.getByName(VANILLA), type)
  assert.throws(() => install(snapshot(entries)), /complete/)
  assert.throws(() => install(snapshot(new Map([...ids()].map(([n, i]) => [n, i + 1])))), /differs/)
  for (const remap of [
    { aliases: new Map([['testmod:alias', VANILLA]]) },
    { overrides: new Map([[VANILLA, 'testmod']]) },
    { blocked: [id] },
    { blocked: new Set() }
  ]) assert.throws(() => install({ ...snapshot(ids()), ...remap }), /no remaps/)
  const unknown = ids(); unknown.delete(VANILLA); unknown.set('minecraft:unknown', id)
  assert.throws(() => install(snapshot(unknown)), /differs/)
  const changed = ids(); changed.set(TWILIGHT, id)
  assert.throws(() => installer(authority(changed)), /Duplicate/)
  const noVanilla = new Map([...unknown].sort())
  assert.throws(() => installer(authority(noVanilla)), /required/)
  const malformed = [
    Buffer.alloc(AUTH_MAX + 1), Buffer.from('name\tid\n'),
    Buffer.from(authority(ids()).toString().replace(VANILLA, 'minecraft:Upper')),
    Buffer.from(authority(ids()).toString().replace(TWILIGHT, VANILLA)),
    Buffer.from(authority(ids()).toString().replace(/\d+\n/, '03\n')),
    Buffer.from(authority(ids()).toString().replace(/\d+\n/, '2147483648\n')),
    Buffer.from(authority(ids()).toString().replace(/\d+\n/, '4294967296\n')),
    Buffer.from(authority(ids()).toString().replace(/\n/g, '\r\n')),
    authority(new Map([...ids()].reverse())),
    Buffer.concat([Buffer.from('\ufeff'), authority(ids())])
  ]
  for (const bad of malformed) assert.throws(() => installer(bad), /PW2 menu/)
})

test('PW2 menu witness is detached exact bytes for all IDs plus vanilla and Twilight titles', () => {
  const entries = ids()
  const view = installer(authority(entries))(snapshot(entries))
  const { manifest, bodies } = samples(entries)
  const observations = verify(manifest, bodies, view)
  assert.equal(observations.length, COUNT)
  assert.ok(Object.isFrozen(observations))
  for (const [i, observed] of observations.entries()) {
    assert.ok(Object.isFrozen(observed))
    assert.equal(observed.containerId, 1 + i % 127)
    assert.equal(observed.type, view.getByName(NAMES[i]))
    assert.equal(observed.type, view.getById(entries.get(NAMES[i])))
    assert.deepEqual([observed.titleKind, observed.title], TITLES[NAMES[i]] ?? ['text', 'PW2'])
  }
  const shifted = new Map([...entries].map(([k, v]) => [k, v - 500]))
  const shiftedView = installer(authority(shifted))(snapshot(shifted))
  assert.throws(() => verify(manifest, bodies, shiftedView), /registry ID mismatch/)
  const changed = samples(shifted)
  assert.equal(verify(changed.manifest, changed.bodies, shiftedView).length, COUNT)
})

test('PW2 menu witness fails closed on malformed, tampered and unsupported writer data', () => {
  const view = installer(authority(ids()))(snapshot(ids()))
  const { manifest, bodies } = samples()
  assert.throws(() => verify(manifest, bodies, { ...view }), /installed/)
  assert.throws(() => verify(manifest, bodies.subarray(0, -1), view), /Missing/)
  assert.throws(() => verify(manifest, Buffer.concat([bodies, Buffer.of(0)]), view), /trailing.*aggregate/)
  assert.throws(() => verify(manifest, Buffer.alloc(SAMPLES_MAX + 1), view), /aggregate/)
  assert.throws(() => verify(Buffer.alloc(SAMPLES_MAX + 1), bodies, view), /size/)
  const flipped = Buffer.from(bodies); flipped[5] ^= 1
  assert.throws(() => verify(manifest, flipped, view), /digest/)
  const wrong = expression => Buffer.from(manifest.toString().replace(...expression))
  assert.throws(() => verify(wrong(['container.chest', 'container.custom']), bodies, view), /table names, positions or titles/)
  assert.throws(() => verify(wrong(['\t1\t', '\t2\t']), bodies, view), /table names, positions or titles/)
  assert.throws(() => verify(wrong([VANILLA, 'minecraft:another']), bodies, view), /table names, positions or titles/)
  assert.throws(() => verify(wrong([/\d+\t[0-9a-f]{64}/, '0\t' + '1'.repeat(64)]), bodies, view), /malformed/)

  const mutateVanilla = (change, expected) => {
    const s = samples(ids(), (name, id, i) => name === VANILLA ? change(name, id, i) : undefined)
    assert.throws(() => verify(s.manifest, s.bodies, view), expected)
  }
  const translated = '{"translate":"container.chest"}'
  mutateVanilla((n, id, i) => packet(2 + i % 127, id, translated), /container or registry ID/)
  mutateVanilla((n, id, i) => packet(1 + i % 127, id + 1, translated), /container or registry ID/)
  mutateVanilla((n, id, i) => packet(1 + i % 127, id, '{"translate":"container.chest","color":"red"}'), /exact original/)
  mutateVanilla((n, id, i) => packet(1 + i % 127, id, '{"translate": "container.chest"}'), /exact original/)
  mutateVanilla((n, id, i) => packet(1 + i % 127, id, translated.replace('chest', 'other')), /exact original/)
  mutateVanilla((n, id, i) => packet(1 + i % 127, id, '\ufeff' + translated), /exact original/)
  mutateVanilla((n, id, i) => Buffer.concat([Buffer.of(0x81, 0), bodyFor(n, id, i).subarray(1)]), /VarInt/)
  mutateVanilla((n, id, i) => Buffer.concat([bodyFor(n, id, i), Buffer.of(0)]), /trailing/)
  for (let len = 1; len < samples().out[VANILLA].length; len++) {
    mutateVanilla((n, id, i) => bodyFor(n, id, i).subarray(0, len), /Unexpected end/)
  }
})

test('same-boot PW2 menu snapshot matches original vanilla/Forge writer bodies for every type', { skip: !SOURCE }, () => {
  const { readSnapshot } = require('./fml3')
  const boundedRead = (name, max) => {
    const path = join(SOURCE, name)
    const size = statSync(path)
    assert.ok(size.isFile() && size.size > 0 && size.size <= max, name)
    const bytes = readFileSync(path)
    assert.equal(bytes.length, size.size)
    return bytes
  }
  const reader = new Reader(boundedRead('forge-registry-12.bin', AUTH_MAX))
  assert.equal(reader.count(255), 3)
  assert.equal(reader.resource(), REGISTRY)
  assert.equal(reader.bool(), true)
  const original = readSnapshot(reader)
  reader.finish()
  const view = installer(boundedRead('menu-types-authority.tsv', AUTH_MAX))(original)
  const concatenated = boundedRead('menu-types-bodies.bin', SAMPLES_MAX)
  const observations = verify(boundedRead('menu-types-samples.tsv', SAMPLES_MAX), concatenated, view)
  assert.equal(observations.length, COUNT)
  assert.deepEqual(observations.filter(row => row.titleKind === 'translate').map(row => [row.type.name, row.title]),
    Object.entries(TITLES).map(([n, t]) => [n, t[1]]))
  assert.equal(observations.filter(row => row.titleKind === 'text' && row.title === 'PW2').length, COUNT - 2)
  assert.deepEqual(concatenated, Buffer.concat(observations.map(({ type }, i) => bodyFor(type.name, type.id, i))))
})
