'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { quarryPlusConfigHandler: h } = require('./pw2-quarryplus-config')
const read = s => h.load(Buffer.from(s))
const list = body => 'unworkableDimensions = [' + body + ']'
test('QuarryPlus reads stock shape, changed ordered resource strings, and nothing else', () => {
  assert.equal(h.version, '1201.1.136')
  assert.ok(Object.isFrozen(h))
  assert.deepEqual(read('# comentario: 🌍\r\n' + list('') + '\r\n'), { unworkableDimensions: [] })
  const v = read(list('\n"minecraft:the_end", # comment\n\'moon\', "a.b-c:foo/bar_0", "moon",\n') + '#fin')
  assert.deepEqual(v.unworkableDimensions, ['minecraft:the_end', 'moon', 'a.b-c:foo/bar_0', 'moon'])
  assert.ok(Object.isFrozen(v) && Object.isFrozen(v.unworkableDimensions))
  assert.notStrictEqual(read(list('')).unworkableDimensions, read(list('')).unworkableDimensions)
})
test('QuarryPlus rejects unexpected structures, TOML types, encodings, and bounds', () => {
  for (const s of [list('"a" "b"'), list('"a",,'), list('"a","#"'), list('"moo\nn"'), list('123'),
    list('["moon"]'), list('"a:b:c"'), list('"a:"'), list('"a B"'), list('"a","MiNe"'), list('"m\\u0061p"'),
    list('true'), list('"a"') + '\nextra=1', list('') + '\n' + list(''), list('') + ']',
    list('') + 'mask', list('\0'), list('') + '\r', '\ufeff' + list(''), 'unworkableDimensions\n=[]',
    'unworkableDimensions=\n[]', '[server]\n' + list(''), list('"'+ 'a'.repeat(256) +'"'),
    list(Array(129).fill('"a"').join(',')), '#'.repeat(16400) + '\n' + list('')])
    assert.throws(() => read(s))
  assert.throws(() => h.load(Buffer.from([0xff])))
  assert.throws(() => h.load(list('')))
  assert.equal(read(list(Array(128).fill('"a"').join(','))).unworkableDimensions.length, 128)
})
