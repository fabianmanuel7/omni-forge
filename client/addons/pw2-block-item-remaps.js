'use strict'

const BLOCKS = 'minecraft:block'
const ITEMS = 'minecraft:item'
const BASKET_OLD = 'farmersdelight:basket'
const BASKET = 'farmersdelight:bamboo_basket'
const SHELL = 'minecraft:shulker_shell'
const SUPPLEMENTARIES = 'supplementaries'
const STOCK_COUNTS = Object.freeze({ [BLOCKS]: 14696, [ITEMS]: 17064 })

function wireId (value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 0x7ffffffe
}

/**
 * Analyze only the known remaps in a decoded PW2 9.3.0 registry snapshot.
 * This is not an installer: all other rows remain the caller's responsibility.
 * ForgeRegistry#getRaw resolves a missing name through aliases, whereas
 * getID(ResourceLocation) uses direct names; never add another numeric row.
 * ForgeRegistry#loadIds treats the override owner as an object selection at
 * the existing key/ID, not a new resource location or an item definition.
 */
function projectPw2BlockItemRemaps (name, snapshot) {
  if (typeof name !== 'string' || !Object.hasOwn(STOCK_COUNTS, name) || !(snapshot?.entries instanceof Map) ||
      !(snapshot.aliases instanceof Map) || !(snapshot.overrides instanceof Map) ||
      !Array.isArray(snapshot.blocked) || snapshot.entries.size !== STOCK_COUNTS[name] ||
      snapshot.blocked.length !== 0) {
    throw new Error('Unexpected PW2 block/item snapshot shape')
  }
  const { entries, aliases, overrides } = snapshot
  if (aliases.size !== 1 || aliases.get(BASKET_OLD) !== BASKET || entries.has(BASKET_OLD)) {
    throw new Error('Unexpected PW2 basket alias')
  }
  const basketId = entries.get(BASKET)
  if (!wireId(basketId) || basketId === 0 || entries.get('minecraft:air') !== 0) {
    throw new Error('Missing or invalid PW2 basket target ID')
  }
  const isItem = name === ITEMS
  if (isItem ? overrides.size !== 1 || overrides.get(SHELL) !== SUPPLEMENTARIES : overrides.size !== 0) {
    throw new Error('Unexpected PW2 block/item override owner')
  }
  const shellId = isItem ? entries.get(SHELL) : undefined
  if (isItem && (!wireId(shellId) || shellId === 0 || shellId === basketId)) {
    throw new Error('Missing or invalid PW2 shulker shell ID')
  }
  entries.forEach((id, key) => {
    if ((key !== BASKET && id === basketId) || (isItem && key !== SHELL && id === shellId)) {
      throw new Error('Repeated PW2 projected registry ID')
    }
  })
  // Keep only projections of the one alias and (items only) one override.
  // Never retain decoded snapshot maps or infer a local behavior from the owner.
  return Object.freeze({
    registry: name,
    observedEntries: entries.size,
    alias: Object.freeze({ oldName: BASKET_OLD, canonicalName: BASKET, canonicalId: basketId }),
    override: isItem ? Object.freeze({ canonicalName: SHELL, canonicalId: shellId, owner: SUPPLEMENTARIES }) : null,
    behaviorApplied: false
  })
}

module.exports = { BLOCKS, ITEMS, projectPw2BlockItemRemaps }
