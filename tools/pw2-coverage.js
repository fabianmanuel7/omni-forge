#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const { TextDecoder } = require('node:util')
const { createHash } = require('node:crypto')
const { RESOURCE } = require('../client/codecs')
const { BASE_REGISTRIES } = require('../client/forge-stock')
const { CORE } = require('../client/policy')
const { CHANNELS: verifiedServerMarkers } = require('../client/addons/pw2-marker-channels')
const { fingerprint } = require('./prehistoric-status')
const status = require('../evidence/prehistoric-world-2-9.3.0.json')

const smallInt = /^(?:0|[1-9][0-9]{0,6})$/
const tmName = /^[a-zA-Z0-9_.\/-]{1,128}$/

// Explicit reviews against PW2 JARs; phase tests do not declare usable
// channels. Matching channels in a profile for a different pack do not count.
const reviewed = Object.freeze({
  'bagus_lib:channel': ['2', 'nine passive PLAY message IDs', 'pw2-audit-channel-inventory.md'],
  'blueprint:net': ['BP1', 'three passive play sample IDs', 'pw2-audit-library-play.md'],
  'backpacked:play': ['1', 'catalog and play samples', 'pw2-audit-backpacked-play.md'],
  'citadel:main_channel': ['1', 'play samples', 'pw2-audit-citadel.md'],
  'comforts:main': ['1', 'two native sleeping-bag PLAY messages; not sent at login', 'pw2-startup-config-recheck.json'],
  'create:main': ['3', 'play samples', 'pw2-audit-create.md'],
  'curios:main': ['1', 'play samples', 'pw2-audit-curios.md'],
  'disenchanting_table:disenchanting_table': ['1', 'native PLAY ID 1 settings; ID 2 not implemented', 'pw2-startup-config-recheck.json'],
  'exposure:packets': ['1', 'three passive play samples', 'pw2-audit-exposure-twilight.md'],
  'framework:play': ['1', 'play samples', 'pw2-audit-framework-play.md'],
  'framework:handshake': ['1', 'four config frames', 'pw2-audit-framework.md'],
  'geckolib:main': ['2', 'twelve passive animation sample IDs', 'pw2-audit-library-play.md'],
  'glitchcore:config_sync': ['1', 'same-boot native receive and session-local config projection', 'pw2-audit-glitchcore.md'],
  'lootr:main_network_channel': ['2', 'play samples', 'pw2-audit-lootr.md'],
  'mezz_config:server_config': ['2', 'native ID 0 identity and ID 1 scoped JEI schema; passive presence only', 'pw2-startup-config-recheck.json'],
  'moonlight:channel': ['0', 'native PLAY ID 4 startup notice only', 'pw2-startup-play-recheck.json'],
  'polymorph:main': ['1', 'play samples', 'pw2-audit-polymorph-comforts.md'],
  'sereneseasons:main': ['1', 'same-boot native receive and dimension-bound cycle projection', 'pw2-audit-serene-seasons-native.md'],
  'signpost:main': ['1', 'native PLAY ID 206 startup notice only', 'pw2-startup-play-recheck.json'],
  'supplementaries:channel': ['0', 'native PLAY ID 1 globe shape and ID 2 username-map framing; passive only', 'pw2-entity-and-globe-recheck.json'],
  'supermartijn642configlib:sync_configs': ['1.1.8', 'native PLAY ID 0; 25 scoped Better Archeology fields', 'pw2-audit-supermartijn.md'],
  'tacz:handshake': ['1.0.14', 'early entity mapping', 'pw2-audit-tacz-entity-sync.md'],
  'tacz:network': ['1.0.14', 'native PLAY IDs 22/23/31/32; entity mapping, asset metadata and clocks; no live reply', 'pw2-entity-and-globe-recheck.json'],
  'tacztweaks:handshake': ['2.15', 'early config frame', 'pw2-audit-tacz-tweaks.md'],
  'twilightforest:channel': ['2', 'two passive play message IDs', 'pw2-audit-exposure-twilight.md'],
  'unearthed_journey:unearthed_journey': ['1', 'play samples', 'pw2-audit-unearthed.md'],
  'wither_spawn_animation:wither_spawn_animation': ['1', 'same-boot native receive and session-local SavedData projection', 'pw2-audit-wither.md']
})

function readCapture (file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
  try {
    const limit = 128 * 1024
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size > limit) throw new Error('Unexpected requirements capture size')
    const bytes = Buffer.allocUnsafe(stat.size + 1)
    let n = 0; let k
    while (n < bytes.length && (k = fs.readSync(fd, bytes, n, bytes.length - n, null)) !== 0) n += k
    if (n !== stat.size) throw new Error('Requirements capture changed during read')
    return bytes.subarray(0, n)
  } finally { fs.closeSync(fd) }
}

function parseRequirements (bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 128 * 1024) throw new Error('Invalid requirements size')
  const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  if (!raw.startsWith('kind\tname\tvalue\taux\n') || !raw.endsWith('\n')) throw new Error('Invalid requirements header')
  const lines = raw.trimEnd().split('\n').slice(1)
  if (lines.length > 650) throw new Error('Too many requirements rows')
  let modList
  const registries = new Set()
  const frames = new Map()
  const configs = new Map()
  const datapacks = new Set()
  const invalid = () => { throw new Error('Invalid or repeated requirements row') }
  for (const line of lines) {
    const [kind, name, value, aux, extra] = line.split('\t')
    if (extra !== undefined || aux === undefined) invalid()
    if (kind === 'mod-list') {
      if (modList || name !== '-' || !smallInt.test(value) || !smallInt.test(aux) ||
          !Number(value) || Number(value) > 1024 || !Number(aux) || Number(aux) > 4096) invalid()
      modList = { mods: Number(value), channels: Number(aux) }
      continue
    }
    if (!modList) invalid()
    if (kind === 'forge-config') {
      if (!tmName.test(name) || !smallInt.test(value) || Number(value) > 1048576 || aux !== '-' || configs.has(name)) invalid()
      configs.set(name, Number(value))
      continue
    }
    if (!RESOURCE.test(name)) invalid()
    if (kind === 'registry-frame') {
      if (!smallInt.test(value) || !smallInt.test(aux) || !Number(value) || Number(value) > 1048576 ||
          Number(aux) > 50000 || frames.has(name) || !registries.has(name)) invalid()
      frames.set(name, { bytes: Number(value), entries: Number(aux) })
      continue
    }
    const set = kind === 'registry-advertised' ? registries : kind === 'datapack-registry' ? datapacks : null
    if (!set || set.has(name) || value !== '-' || aux !== '-') invalid()
    set.add(name)
  }
  if (!modList || !registries.size || frames.size !== registries.size || !configs.size) {
    throw new Error('Incomplete requirements capture')
  }
  return {
    source: 'Original Forge login queue in stock PW2 laboratory; no player or login.',
    sha256: createHash('sha256').update(bytes).digest('hex'),
    modList,
    registries: [...frames].map(([name, data]) => ({ name, ...data })),
    datapackRegistries: [...datapacks],
    configs: [...configs].map(([name, bytes]) => ({ name, bytes }))
  }
}

const stockDatapacks = require('../evidence/fixtures/pw2-stock-login-requirements.json').datapackRegistries
const naturalistWriterVerified = new Set(stockDatapacks.filter(name => name.startsWith('naturalist:') && name.endsWith('_variant')))
const otherWriterVerified = new Set([
  'create:potato_projectile/type',
  'exposure:color_palette', 'exposure:filter', 'exposure:lens',
  'moonlight:map_markers', 'moonlight:soft_fluids',
  'twilight:magic_paintings', 'twilight:restrictions'
])

const forgeProjectionEvidence = new Set(['minecraft:block', 'minecraft:item', 'minecraft:fluid', 'forge:fluid_type'])

function coverage (requirements) {
  if (fingerprint(status.inventory) !== status.statusSha256) throw new Error('STATUS inventory failed its integrity check')
  const channels = status.inventory.channels.filter(([, , allowedAbsent]) => allowedAbsent === false)
    .map(([name, version]) => {
      const review = Object.hasOwn(reviewed, name) && reviewed[name]
      if (Object.hasOwn(CORE, name) && CORE[name] === version) {
        // A negotiated version alone does not make the vanilla tier decoder work with PW2.
        return name === 'forge:tier_sorting'
          ? { name, version, coverage: 'core-version', knownCorePlayMismatch: true, evidence: 'pw2-startup-play-recheck.json' }
          : { name, version, coverage: 'core-version' }
      }
      if (version === '1' && verifiedServerMarkers.includes(name)) {
        return { name, version, coverage: 'server-declared-zero-indexed', evidence: 'pw2-marker-declarations-recheck.md' }
      }
      if (review && review[0] === version) return { name, version, coverage: 'partial-reviewed', phase: review[1], evidence: review[2] }
      return { name, version, coverage: 'not-listed-as-reviewed' }
    })
  return {
    pack: status.pack, version: status.version, forge: status.forge,
    joinVerified: false, completeProfile: false,
    requiredStatusChannels: channels.length,
    matchingCoreChannelVersions: channels.filter(c => c.coverage === 'core-version').length,
    requiredChannelsMissingInCoreClient: channels.filter(c => c.coverage !== 'core-version').length,
    matchingCoreChannelsWithKnownPlayMismatch: channels.filter(c => c.knownCorePlayMismatch === true).length,
    verifiedServerMarkerChannels: channels.filter(c => c.coverage === 'server-declared-zero-indexed').length,
    partiallyReviewedChannels: channels.filter(c => c.coverage === 'partial-reviewed').length,
    otherChannels: channels.filter(c => c.coverage === 'not-listed-as-reviewed').length,
    forgeRegistrySnapshots: requirements.registries.length,
    forgeConfigDocs: requirements.configs.length,
    syncedDatapackRegistries: requirements.datapackRegistries.length,
    combinedDatapackWriterEvidence: {
      stockModRegistries: 56,
      stockModRows: 339,
      profileActivated: false,
      evidence: 'pw2-remap-and-datapack-recheck.json'
    },
    datapackRegistryWriterEvidence: {
      // Stock registry serialization and reader tested; no live profile admission.
      verified: requirements.datapackRegistries.filter(name => naturalistWriterVerified.has(name) || otherWriterVerified.has(name)),
      pending: requirements.datapackRegistries.filter(name => !naturalistWriterVerified.has(name) && !otherWriterVerified.has(name))
    },
    channels,
    forgeRegistries: requirements.registries.map(row => ({
      ...row, nameKnownToStockValidator: BASE_REGISTRIES.has(row.name),
      hasPassivePw2Projection: forgeProjectionEvidence.has(row.name)
    })),
    forgeConfigs: requirements.configs,
    datapackRegistries: requirements.datapackRegistries
  }
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2)
    const result = args.length === 0
      ? coverage(require('../evidence/fixtures/pw2-stock-login-requirements.json'))
      : args.length === 2 && args[0] === '--capture' ? parseRequirements(readCapture(args[1])) : null
    if (!result) throw new Error('Usage: node tools/pw2-coverage.js [--capture REQUIREMENTS_TSV]')
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exitCode = 1
  }
}

module.exports = { parseRequirements, coverage }
