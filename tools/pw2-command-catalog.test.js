'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { parseCatalog, compareSnapshot, report } = require('./pw2-command-catalog')
const header = 'name\tid\tserializerClass\targumentClasses\tevidence\tfile'
const info = 'net.minecraft.commands.synchronization.SingletonArgumentInfo'
const source = [header, ...Array.from({ length: 85 }, (_, i) =>
  'candidate:name_' + i + '\t' + i + '\t' + (i === 2
    ? info + '\tcom.test.Type\tsingleton-native-tree\tcommand-singleton-2.bin'
    : 'com.test.Info\t-\tmetadata-only\t-'))].join('\n') + '\n'
const parse = text => parseCatalog(Buffer.from(text))
const snapshot = rows => ({ entries: new Map(rows.map(({ name,id }) => [name,id])),
  aliases: new Map(), overrides: new Map(), blocked: [] })

test('native command catalog is keyed with names and session IDs, not inferred packet bodies', () => {
  const rows = parse(source)
  assert.equal(rows.length, 85)
  assert.deepEqual(rows[2], { name: 'candidate:name_2', id: 2, serializer: info, argumentClasses: ['com.test.Type'],
    evidence: 'singleton-native-tree', file: 'command-singleton-2.bin' })
  assert.equal(rows[1].file, null)
  const same = snapshot(rows)
  assert.doesNotThrow(() => compareSnapshot(rows, same))
  const drift = snapshot(rows)
  drift.entries.set(rows[2].name, 89)
  assert.throws(() => compareSnapshot(rows, drift), /disagree/)
  same.aliases.set('candidate:old', 'candidate:name_2')
  assert.throws(() => compareSnapshot(rows, same), /disagree/)
})

test('native command catalog rejects missing rows, duplicate IDs, malformatted class and false evidence', () => {
  for (const broken of [source.slice(0,-1), '\uFEFF'+source, source + source.split('\n')[1] + '\n',
    source.replace('name_1\t1\t', 'name_1\t0\t'), source.replace('name_1', 'name_0'),
    source.replace('com.test.Type', '../Test'), source.replace('-2.bin', '-3.bin'),
    source.replace(info, 'com.test.InventedInfo'), source.replace('singleton-native-tree', 'metadata-only')]) {
    assert.throws(() => parse(broken))
  }
})
const native = process.env.OMNI_PW2_COMMAND_NATIVE_DIR
test('all original command serializers agree with the same stock Forge snapshot', { skip: !native }, () => {
  const evidence = report(native)
  assert.equal(evidence.registered, 85)
  assert.ok(evidence.nativeSingletonTrees > 0)
  assert.equal(evidence.mixed.length, 2)
  assert.equal(evidence.matchedSameBootNameAndId, true)
})
