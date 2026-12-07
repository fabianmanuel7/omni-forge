'use strict'

const { datapackRegistries } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const { REGISTRY: PROJECTILE, decodeProjectileRegistry } = require('./create-projectile-registry')
const { SOFT, MARKERS, decodeMoonlightRegistry } = require('./moonlight-datapack-registries')
const { FILTER, COLOR_PALETTE, decodePw2ExposureFilterRegistry, decodePw2ExposureColorPaletteRegistry } = require('./pw2-exposure-datapack')
const { REGISTRY: LENS, decodePw2ExposureLensRegistry } = require('./pw2-exposure-lens')
const { PAINTINGS, RESTRICTIONS, decodePw2TwilightDatapackRegistry } = require('./pw2-twilight-datapack')
const { decodePw2NaturalistRegistries } = require('./pw2-naturalist')

const modKeys = new Set(datapackRegistries)
// Minecraft 1.20.1 RegistrySynchronization.m_268833_() registers these six
// vanilla network codecs separately from the Forge-advertised mod list.
const vanillaKeys = new Set([
  'minecraft:worldgen/biome', 'minecraft:chat_type', 'minecraft:trim_pattern',
  'minecraft:trim_material', 'minecraft:dimension_type', 'minecraft:damage_type'
])
const individual = new Map([
  [PROJECTILE, decodeProjectileRegistry],
  [SOFT, decodeMoonlightRegistry],
  [MARKERS, decodeMoonlightRegistry],
  [FILTER, decodePw2ExposureFilterRegistry],
  [COLOR_PALETTE, decodePw2ExposureColorPaletteRegistry],
  [LENS, decodePw2ExposureLensRegistry],
  [PAINTINGS, decodePw2TwilightDatapackRegistry],
  [RESTRICTIONS, decodePw2TwilightDatapackRegistry]
])
const invalid = detail => { throw new Error('PW2 datapack set: ' + detail) }

function assertPw2DatapackNames (advertisedNames) {
  if (modKeys.size !== 56 || !Array.isArray(advertisedNames) || advertisedNames.length !== modKeys.size) {
    invalid('expected the 56 advertised mod registries')
  }
  const seen = new Set()
  for (const key of advertisedNames) {
    if (!modKeys.has(key) || seen.has(key)) invalid('unexpected or repeated advertised registry')
    seen.add(key)
  }
}

// Standalone laboratory composer for an already-parsed full dimension codec.
// This does not install a policy, use a socket, or treat vanilla registry
// contents as validated. Each mod gets its typed, existing reader exactly
// once; only the detached projections leave this function.
function decodePw2DatapackSet (codec, advertisedNames) {
  assertPw2DatapackNames(advertisedNames)
  const root = codec?.value
  if (codec?.type !== 'compound' || !root || typeof root !== 'object' || Array.isArray(root)) {
    invalid('expected the full dimension compound')
  }
  const keys = Object.keys(root)
  if (keys.length !== modKeys.size + vanillaKeys.size) invalid('unexpected or missing dimension codec key')
  for (const key of keys) {
    if (!modKeys.has(key) && !vanillaKeys.has(key)) invalid('unexpected dimension codec key')
    if (root[key]?.type !== 'compound') invalid('expected a registry compound')
  }

  const result = new Map()
  // Retain the original by-ID maps and build only the missing by-name index.
  // Naturalist also enforces its biome budget across all 48 registries here.
  for (const [key, byId] of decodePw2NaturalistRegistries(codec)) {
    const byName = new Map()
    for (const row of byId.values()) byName.set(row.name, row)
    result.set(key, { byId, byName })
  }
  for (const [key, decode] of individual) {
    if (!modKeys.has(key) || result.has(key)) invalid('unexpected or overlapping decoder')
    result.set(key, decode(codec, key))
  }
  if (result.size !== modKeys.size) invalid('incomplete decoder set')
  return result
}

module.exports = { decodePw2DatapackSet, assertPw2DatapackNames }
