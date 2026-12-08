'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { parsePw2InventorySorterConfig: parse } = require('./pw2-inventory-sorter-config')
const fixtures = join(__dirname, '../evidence/fixtures/pw2-inventory-sorter-config')
const toml = (containers, slots, other = '') => Buffer.from('[blacklists]\ncontainerBlacklist = ' + containers +
  '\nslotBlacklist = ' + slots + '\n' + other)

test('matches checked native NightConfig reader/Forge spec vectors', () => {
  const native = readFileSync(join(fixtures, 'native.tsv'), 'utf8').trimEnd().split('\n')
  assert.equal(native.length, 2)
  for (const row of native) {
    const [file, nativeContainer, nativeSlot] = row.split('\t')
    const decode = value => value === '-' ? [] : value.split(',').map(x => Buffer.from(x, 'base64').toString('utf8'))
    assert.deepEqual(parse(readFileSync(join(fixtures, file))), {
      containerBlacklist: decode(nativeContainer),
      slotBlacklist: decode(nativeSlot)
    })
  }
})

test('validated config snapshots and both arrays are independent and deeply immutable', () => {
  const body = toml('["minecraft:generic_9x3", "minecraft:generic_9x3", "Minecraft:case"]', '["a.Outer$Inner"]')
  const snapshot = parse(body)
  body.fill(0)
  assert.deepEqual(snapshot, {
    containerBlacklist: ['minecraft:generic_9x3', 'minecraft:generic_9x3', 'Minecraft:case'],
    slotBlacklist: ['a.Outer$Inner']
  })
  assert.throws(() => snapshot.slotBlacklist.push('bad.Slot'), TypeError)
  assert.throws(() => { snapshot.containerBlacklist[0] = 'changed' }, TypeError)
  assert.throws(() => { snapshot.containerBlacklist = [] }, TypeError)
  assert.deepEqual(parse(toml('[]', '[]')), { containerBlacklist: [], slotBlacklist: [] })
})

test('fail closed on invalid UTF-8, wrong shape, duplicates, wrong types and budget overflow', () => {
  const good = toml('[]', '[]')
  const malformed = [
    null, [], good.toString(), Buffer.alloc(0), Buffer.alloc(64 * 1024 + 1),
    Buffer.concat([Buffer.from([239, 187, 191]), good]), Buffer.concat([good, Buffer.from([0xc0, 0x80])]),
    toml('[]', '[]', '# nul\0'), Buffer.from('[blacklists]\ncontainerBlacklist=[]'),
    toml('[]', '[]', '[another]\na = 1'), toml('[]', '[]', 'extra = []'), toml('{}', '[]'),
    toml('"x"', '[]'), toml('[]', '[1]'), toml('[]', '[[1]]'), toml('[]', '["x", false]'),
    toml('[]', '[]', 'slotBlacklist = []'), toml('[]', '[]', '[blacklists]\nslotBlacklist=[]'),
    toml('[]', '["\\u0000"]'), toml('[]', '["\\uD800"]'),
    toml('[]', JSON.stringify(['x'.repeat(1025)])), toml(JSON.stringify(Array(4097).fill('x')), '[]')
  ]
  for (const bad of malformed) assert.throws(() => parse(bad), /PW2 Inventory Sorter config/)
})
