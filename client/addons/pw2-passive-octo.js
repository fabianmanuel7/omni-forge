'use strict'

// OctoLib 0.5.0.2: config sync is an ID plus a UTF-8 document. Limit
// ImmersiveUI to its actual flat scalar dialect. No general YAML loader,
// templates, links, disk writes or conversion of keys to object properties.
const flags = new Set(['enableAdvancementToastItems', 'enableCurseFormatting', 'enableEnchantParticles',
  'enableFloatingItemRotation', 'enableHotbarSelectorAnimation', 'enableMatchingItemHovering',
  'enableRarityParticles', 'enableScreenShake', 'enableVanillaSlotHighlighting', 'renderHotbarSelectorAboveItems'])
const numeric = new Set(['floatingItemEasingSpeed', 'floatingItemRotationAmplitude', 'hotbarSelectorSpeed',
  'hoveredItemScale', 'matchingItemHoverAmplitude', 'shakeAmplitude', 'shakeTimer'])

function readOcto (r) {
  const mod = r.string(96)
  if (mod !== 'immersiveui') throw new Error('Unexpected OctoLib configuration: ' + mod)
  const source = r.string(32767)
  const values = new Map()
  for (const line of source.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue
    const match = /^([a-zA-Z]+): (true|false|-?\d+(?:\.\d+)?)$/.exec(line)
    if (!match || values.has(match[1])) throw new Error('Invalid or repeated ImmersiveUI entry')
    const [, key, value] = match
    if (flags.has(key) && (value === 'true' || value === 'false')) values.set(key, value === 'true')
    else if (numeric.has(key) && Number.isFinite(Number(value)) && (key !== 'shakeTimer' || Number.isSafeInteger(Number(value)))) {
      values.set(key, Number(value))
    } else throw new Error('Unknown ImmersiveUI scalar')
  }
  if (values.size !== flags.size + numeric.size) throw new Error('Incomplete ImmersiveUI packet')
  return { kind: 'immersive_ui_options', count: values.size }
}
module.exports = { readOcto }
