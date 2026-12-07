'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { verify } = require('./pw2-verify-registry-export')
const b = Buffer.from

function fixture () {
  return {
    registry: b('minecraft:block\t0\tminecraft:air\nminecraft:block\t1\tminecraft:stone\nminecraft:item\t1\tminecraft:stone\nminecraft:entity_type\t1\tminecraft:pig\nminecraft:particle_type\t1\tminecraft:flame\nminecraft:recipe_serializer\t1\tminecraft:crafting_shaped\n'),
    metadata: b('minecraft:block\tblocked\t8\nminecraft:block\talias\tminecraft:old_stone\tminecraft:stone\nminecraft:item\toverride\tminecraft:stone\ttestmod\n'),
    states: b('0\tminecraft:air\t\n2\tminecraft:stone\tside=top,waterlogged=false\n'),
    counts: b('minecraft:block\t2\nminecraft:item\t1\nminecraft:entity_type\t1\nminecraft:particle_type\t1\nminecraft:recipe_serializer\t1\nblock_states\t2\n')
  }
}

test('retains state counts and sparse-ID information without claiming a login', () => {
  const report = verify(fixture())
  assert.equal(report.registries['minecraft:block'], 2)
  assert.deepEqual(report.blockStates, { count: 2, maxId: 2, distinctBlocks: 2 })
  assert.deepEqual(report.metadata, { alias: 1, override: 1, blocked: 1 })
  assert.equal(Object.keys(report.sha256).length, 4)
  assert.ok(Object.values(report.sha256).every(value => /^[a-f0-9]{64}$/.test(value)))
})

test('fails closed on missing registries, duplicate IDs, or incomplete counts', () => {
  const f = fixture()
  assert.throws(() => verify({ ...f, registry: b('minecraft:block\t0\tminecraft:air\n') }), /major registry/)
  assert.throws(() => verify({ ...f, registry: b(f.registry + 'minecraft:block\t1\tminecraft:other\n') }), /duplicate/)
  assert.throws(() => verify({ ...f, counts: b(String(f.counts).replace('block_states\t2', 'block_states\t3')) }), /state count/)
})

test('fails closed on unknown states, duplicate properties, or metadata with an unexpected type', () => {
  const f = fixture()
  assert.throws(() => verify({ ...f, states: b(String(f.states).replace('minecraft:stone', 'unknown:test')) }), /unknown block/)
  assert.throws(() => verify({ ...f, states: b(String(f.states).replace('waterlogged=false', 'side=down')) }), /property/)
  assert.throws(() => verify({ ...f, metadata: b('minecraft:block\tbogus\t1\n') }), /metadata/)
})

test('PW2 fingerprint tolerates only the explicitly instrumented mod ID and version', () => {
  const { verifyInstrumentedStatus } = require('./pw2-verify-registry-export')
  const { mods, channels } = require('../evidence/prehistoric-world-2-9.3.0.json').inventory
  const status = {
    protocol: 763, fml: 3, truncated: false, modCount: mods.length + 1,
    mods: [...mods, ['omni_pw2_registry_probe', '1']].map(([id, version]) => ({ id, version })),
    channels: channels.map(([name, version, required]) => ({ name, version, required }))
  }
  assert.equal(verifyInstrumentedStatus(status).originalInventoryMatches, true)
  assert.throws(() => verifyInstrumentedStatus({ ...status, channels: status.channels.slice(1) }), /beyond/)
  assert.throws(() => verifyInstrumentedStatus({ ...status, mods: status.mods.slice(0, -1), modCount: mods.length }), /missing/)
})

test('streamed validation matches in-memory verification across chunk boundaries', async () => {
  const { mkdtemp, writeFile, rm } = require('node:fs/promises')
  const { tmpdir } = require('node:os')
  const { join } = require('node:path')
  const { verifyDisk } = require('./pw2-verify-registry-export')
  const dir = await mkdtemp(join(tmpdir(), 'pw2-registries-test-'))
  try {
    const f = fixture()
    const count = 8193
    f.counts = b(String(f.counts).replace('block_states\t2', 'block_states\t' + count))
    f.states = b('0\tminecraft:air\t\n' + Array.from({ length: count - 1 }, (_, i) =>
      (i + 1) + '\tminecraft:stone\tvariant=great_rock\n').join(''))
    const names = { registry: 'pw2-forge-registries.tsv', metadata: 'pw2-forge-registry-metadata.tsv',
      states: 'pw2-block-states.tsv', counts: 'pw2-registry-counts.tsv' }
    for (const [key, name] of Object.entries(names)) await writeFile(join(dir, name), f[key])
    assert.deepEqual(await verifyDisk(dir), verify(f))
    await writeFile(join(dir, names.states), f.states.subarray(0, -1))
    await assert.rejects(verifyDisk(dir), /final line ending/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
