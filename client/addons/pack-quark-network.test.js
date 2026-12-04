'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { parseUncompressed } = require('prismarine-nbt')
const { str } = require('../codecs')
const { decodeQuarkClientbound: decode, createQuarkNetworkObserver } = require('./pack-quark-network')

const golden = new Map(readFileSync(process.env.OMNI_QUARK_NETWORK_GOLDEN ?? join(__dirname, 'pack-quark-network-golden.txt'), 'utf8')
  .trimEnd().split('\n').map(line => {
    const [prefix, kind, hex] = line.split(' ')
    assert.equal(prefix, 'OMNI_QUARK_PACKET')
    return [kind, Buffer.from(hex, 'hex')]
  }))
const syntheticPlayer = '12345678-1234-5678-9abc-0123456789ab'

test('17 original Java registrations prove all four clientbound layouts and wrong-direction rejection', () => {
  assert.equal(golden.size, 17)
  assert.deepEqual([...golden.values()].map(packet => packet[0]), [...Array(17).keys()])
  for (const packet of [...golden.values()].slice(0, 13)) {
    assert.throws(() => decode(packet), /clientbound discriminator/)
  }
  assert.deepEqual(decode(golden.get('variant')), { kind: 'variant_restore', variant: 'quark:red_shingles' })
  assert.deepEqual(decode(golden.get('emote')), { kind: 'emote', emote: 'wave café', playerUuid: syntheticPlayer, tier: -3 })
  const trident = decode(golden.get('trident'))
  assert.equal(trident.entityId, 12345)
  assert.equal(trident.stack.itemId, 1139)
  assert.equal(trident.stack.count, 1)
  assert.equal(parseUncompressed(trident.stack.nbt, 'big').value.Fixture.value, 'Local Quark')
  assert.deepEqual(decode(golden.get('share_update')), {
    kind: 'item_shared', senderName: { text: 'Fictional Player' }, senderUuid: syntheticPlayer, stack: trident.stack
  })
})

test('observer stays passive, validates complete frames, and bounds chat observation', () => {
  const observer = createQuarkNetworkObserver()
  const neverSend = { write: () => assert.fail('observer must not send') }
  for (const packet of [...golden.values()].slice(-4)) {
    observer.handler.play(packet, neverSend)
    assert.throws(() => observer.handler.play(packet.subarray(0, -1), neverSend), /end of packet/)
    assert.throws(() => observer.handler.play(Buffer.concat([packet, Buffer.from([0])]), neverSend), /trailing packet data/)
  }
  assert.equal(observer.state().latest.size, 4)
  observer.state().latest.get('item_shared').stack.nbt.fill(0)
  assert.deepEqual(observer.state().latest.get('item_shared'), decode(golden.get('share_update')))

  const shared = json => Buffer.concat([Buffer.from([16]), str(json), Buffer.alloc(17)])
  assert.throws(() => observer.handler.play(shared('null'), neverSend), /Invalid Quark chat component/)
  assert.throws(() => observer.handler.play(shared('['.repeat(50) + '"deep"' + ']'.repeat(50)), neverSend), /depth limit/)
  assert.throws(() => observer.handler.play(shared(JSON.stringify(Array(4096).fill('row'))), neverSend), /node limit/)
  assert.throws(() => observer.handler.play(shared('{bad JSON}'), neverSend), SyntaxError)
  assert.equal(observer.state().observed, 4)
})
