'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { parseRequirements, coverage } = require('./pw2-coverage')

const source = [
  'kind\tname\tvalue\taux',
  'mod-list\t-\t371\t175',
  'registry-advertised\tminecraft:block\t-\t-',
  'datapack-registry\texposure:lens\t-\t-',
  'registry-frame\tminecraft:block\t620011\t14696',
  'forge-config\tforge-server.toml\t1000\t-'
].join('\n') + '\n'

test('stock requirements parser records registries/configs without contents', () => {
  const r = parseRequirements(Buffer.from(source))
  assert.deepEqual(r.modList, { mods: 371, channels: 175 })
  assert.deepEqual(r.registries, [{ name: 'minecraft:block', entries: 14696, bytes: 620011 }])
  assert.deepEqual(r.datapackRegistries, ['exposure:lens'])
  assert.deepEqual(r.configs, [{ name: 'forge-server.toml', bytes: 1000 }])
  assert.match(r.sha256, /^[0-9a-f]{64}$/)
})

test('malformed, changed, repeated and incomplete manifest rows are rejected', () => {
  for (const text of [
    '\uFEFF' + source,
    source.replace('371\t175', '371\t99999'),
    source.replace('registry-frame\tminecraft:block', 'registry-frame\tminecraft:item'),
    source.replace('620011\t14696', '620011\t60000'),
    source.replace('datapack-registry\texposure:lens', 'invented\texposure:lens'),
    source.replace(/registry-frame.*\n/, ''),
    source + 'forge-config\tforge-server.toml\t1\t-\n',
    source.slice(0, -1)
  ]) assert.throws(() => parseRequirements(Buffer.from(text)))
  assert.throws(() => parseRequirements(Buffer.alloc(129 * 1024)), /size/)
})

test('coverage classifies every stock-required channel once and never treats a partial review as admission', () => {
  const scope = coverage(parseRequirements(Buffer.from(source)))
  assert.equal(scope.joinVerified, false)
  assert.equal(scope.completeProfile, false)
  assert.equal(scope.requiredStatusChannels, 93)
  assert.equal(scope.matchingCoreChannelVersions, 1)
  assert.equal(scope.partiallyReviewedChannels, 27)
  assert.equal(scope.otherChannels, 61)
  assert.equal(scope.verifiedServerMarkerChannels, 4)
  assert.equal(scope.requiredChannelsMissingInCoreClient, 92)
  assert.equal(scope.matchingCoreChannelsWithKnownPlayMismatch, 1)
  assert.equal(scope.channels.length, new Set(scope.channels.map(c => c.name)).size)
  assert.equal(scope.partiallyReviewedChannels + scope.matchingCoreChannelVersions + scope.otherChannels + scope.verifiedServerMarkerChannels, 93)
  assert.deepEqual(scope.channels.find(c => c.name === 'framework:handshake'), {
    name: 'framework:handshake', version: '1', coverage: 'partial-reviewed', phase: 'four config frames', evidence: 'pw2-audit-framework.md'
  })
  assert.equal(scope.channels.find(c => c.name === 'sereneseasons:main').coverage, 'partial-reviewed')
  assert.equal(scope.channels.find(c => c.name === 'supermartijn642configlib:sync_configs').coverage, 'partial-reviewed')
  assert.equal(scope.channels.find(c => c.name === 'forge:tier_sorting').knownCorePlayMismatch, true)
  assert.equal(scope.channels.find(c => c.name === 'deep_aether:deep_aether').coverage, 'server-declared-zero-indexed')
  assert.notEqual(scope.channels.find(c => c.name === 'deep_aether:main').coverage, 'server-declared-zero-indexed')
  for (const name of ['moonlight:channel', 'supplementaries:channel', 'signpost:main', 'mezz_config:server_config',
    'disenchanting_table:disenchanting_table', 'tacz:network']) {
    assert.equal(scope.channels.find(c => c.name === name).coverage, 'partial-reviewed')
  }
  assert.match(scope.channels.find(c => c.name === 'tacz:network').phase, /22\/23\/31\/32/)
  assert.match(scope.channels.find(c => c.name === 'supplementaries:channel').phase, /ID 1 globe/)
  assert.equal(scope.forgeRegistries[0].nameKnownToStockValidator, true)
  assert.equal(scope.forgeRegistries[0].hasPassivePw2Projection, true)
})

test('committed stock ModList requirements inventory is complete for the recorded Forge queue', () => {
  const stock = require('../evidence/fixtures/pw2-stock-login-requirements.json')
  const scope = coverage(stock)
  assert.equal(scope.forgeRegistrySnapshots, 28)
  assert.equal(scope.forgeConfigDocs, 36)
  assert.equal(scope.syncedDatapackRegistries, 56)
  assert.equal(scope.forgeRegistries.filter(x => x.hasPassivePw2Projection).length, 4)
  assert.deepEqual(scope.combinedDatapackWriterEvidence, {
    stockModRegistries: 56, stockModRows: 339, profileActivated: false,
    evidence: 'pw2-remap-and-datapack-recheck.json'
  })
  assert.equal(scope.datapackRegistryWriterEvidence.verified.length, 56)
  assert.deepEqual(scope.datapackRegistryWriterEvidence.pending, [])
  assert.equal(scope.datapackRegistries.filter(x => x.startsWith('naturalist:')).length, 48)
  assert.ok(scope.datapackRegistries.includes('exposure:lens'))
})
