'use strict'

// Opt-in tooling only. No mock mod IDs or versions borrowed from the status.
// buildPolicy checks these exact factories
// and instantiates state afresh every time, including on reconnect.
const mapping = require('./addons/pw2-tacz-entity-sync')
const tweaks = require('./addons/pw2-tacz-tweaks')
const { canonicalInventory, fingerprint } = require('../tools/prehistoric-status')

const STOCK_SHA256 = 'ee7923291513f86647f92fbb2cfcc8114c2a1a2e5a8f7d03a32caea459c98f10'

function verifyPw2CandidateInventory (inventory) {
  // Accept normalized STATUS capture output, not a caller's precomputed hash.
  // Missing versions may stringify as null, so verify types before hashing.
  if (inventory?.protocol !== 763 || inventory.fml !== 3 || inventory.truncated !== false ||
      !Array.isArray(inventory.mods) || inventory.mods.length !== 370 ||
      !Array.isArray(inventory.channels) || inventory.channels.length !== 172 ||
      !inventory.mods.every(m => typeof m?.id === 'string' &&
        (typeof m.version === 'string' || m.version === null)) ||
      !inventory.channels.every(c => typeof c?.name === 'string' &&
        typeof c.version === 'string' && typeof c.required === 'boolean')) {
    throw new Error('Expected a complete stock PW2 9.3.0 STATUS inventory')
  }
  const sha = fingerprint(canonicalInventory(inventory))
  if (sha !== STOCK_SHA256) throw new Error('Exact stock PW2 9.3.0 STATUS fingerprint mismatch')
  return sha
}

function createPw2CandidateProfile ({ liveSereneSeasons = false, liveGlitchCore = false, liveWitherSpawnAnimation = false, liveConfigLib = false, liveCraftingOnAStick = false, liveFarmersDelight = false, liveMezzConfig = false, liveYungsCave = false, liveSoulFire = false, liveSmallServerConfigs = false, liveParticular = false, livePatchouli = false, liveKambrikTest = false, liveEndermanFlash = false, liveBountifulClipboard = false, liveAquamiraeScroll = false, liveBountifulAlert = false, liveJeArchaeology = false, liveEasyMagic = false, liveSimpleBedrock = false, liveCreateAddition = false, liveBountifulBoardSelect = false, liveInventorySorterPassive = false } = {}) {
  if (typeof liveSereneSeasons !== 'boolean') throw new TypeError('Expected a boolean Serene Seasons opt-in')
  if (typeof liveGlitchCore !== 'boolean') throw new TypeError('Expected a boolean GlitchCore opt-in')
  if (typeof liveWitherSpawnAnimation !== 'boolean') throw new TypeError('Expected a boolean Wither opt-in')
  if (typeof liveConfigLib !== 'boolean') throw new TypeError('Expected a boolean ConfigLib opt-in')
  if (typeof liveCraftingOnAStick !== 'boolean') throw new TypeError('Expected a boolean Crafting on a Stick opt-in')
  if (typeof liveMezzConfig !== 'boolean' || typeof liveYungsCave !== 'boolean') throw new TypeError('Expected boolean MezzConfig and YUNG opt-ins')
  if (typeof liveSoulFire !== 'boolean') throw new TypeError('Expected boolean Soul Fire opt-in')
  const channels = {}
  const factories = {}
  if (liveSereneSeasons) {
    const { CHANNEL, VERSION, createPw2LiveSereneSeasonsHandler } = require('./addons/pw2-serene-seasons')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveSereneSeasonsHandler
  }
  if (liveGlitchCore) {
    const { CHANNEL, VERSION, createGlitchCoreConfigHandler } = require('./addons/pw2-glitchcore')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createGlitchCoreConfigHandler
  }
  if (liveWitherSpawnAnimation) {
    const { CHANNEL, VERSION, createPw2LiveWitherHandler } = require('./addons/pw2-wither')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveWitherHandler
  }
  if (liveConfigLib) {
    const { CHANNEL, VERSION, createPw2LiveConfigLibHandler } = require('./addons/pw2-supermartijn')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveConfigLibHandler
  }
  if (typeof liveFarmersDelight !== 'boolean') throw new TypeError('Expected a boolean Farmer’s Delight opt-in')
  if (liveFarmersDelight) {
    const { CHANNEL, VERSION, createPw2FarmersDelightHandler } = require('./addons/pw2-farmers-delight')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2FarmersDelightHandler
  }
  if (liveCraftingOnAStick) {
    const { CHANNEL, VERSION, createPw2CraftingOnAStickHandler } = require('./addons/pw2-crafting-on-a-stick')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2CraftingOnAStickHandler
  }
  if (liveMezzConfig) {
    const { CHANNEL, VERSION, createPw2LiveMezzConfigHandler } = require('./addons/pw2-live-mezz-config')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveMezzConfigHandler
  }
  if (liveYungsCave) {
    const { CHANNEL, VERSION, createPw2LiveYungsCaveHandler } = require('./addons/pw2-live-yungs-cave')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveYungsCaveHandler
  }
  if (liveSoulFire) {
    const { CHANNEL, VERSION, createPw2LiveSoulFireHandler } = require('./addons/pw2-live-soul-fire')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveSoulFireHandler
  }
  if (typeof liveParticular !== 'boolean') throw new TypeError('Expected a boolean Particular opt-in')
  if (liveParticular) {
    const { CHANNEL, VERSION, createPw2LiveParticularHandler } = require('./addons/pw2-live-particular')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveParticularHandler
  }
  if (typeof livePatchouli !== 'boolean' || typeof liveKambrikTest !== 'boolean') throw new TypeError('Expected boolean Patchouli and Kambrik opt-ins')
  if (livePatchouli) {
    const { CHANNEL, VERSION, createPw2LivePatchouliHandler } = require('./addons/pw2-patchouli')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LivePatchouliHandler
  }
  if (liveKambrikTest) {
    const { CHANNEL, VERSION, createPw2LiveKambrikTestHandler } = require('./addons/pw2-kambrik-test')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveKambrikTestHandler
  }
  if (typeof liveEndermanFlash !== 'boolean' || typeof liveBountifulClipboard !== 'boolean') throw new TypeError('Expected boolean Enderman Overhaul and Bountiful opt-ins')
  if (liveEndermanFlash) {
    const { CHANNEL, VERSION, createPw2LiveEndermanFlashHandler } = require('./addons/pw2-enderman-flash')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveEndermanFlashHandler
  }
  if (liveBountifulClipboard) {
    const { CHANNEL, VERSION, createPw2LiveBountifulClipboardHandler } = require('./addons/pw2-bountiful-clipboard')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveBountifulClipboardHandler
  }
  if (typeof liveAquamiraeScroll !== 'boolean') throw new TypeError('Expected boolean Aquamirae opt-in')
  if (liveAquamiraeScroll) {
    const { CHANNEL, VERSION, createPw2LiveAquamiraeScrollHandler } = require('./addons/pw2-aquamirae-scroll')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveAquamiraeScrollHandler
  }
  if (typeof liveBountifulAlert !== 'boolean') throw new TypeError('Expected boolean Bountiful alert opt-in')
  if (liveBountifulAlert) {
    const { CHANNEL, VERSION, createPw2LiveBountifulAlertHandler } = require('./addons/pw2-bountiful-alert')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveBountifulAlertHandler
  }
  if (typeof liveJeArchaeology !== 'boolean') throw new TypeError('Expected a boolean JEArchaeology opt-in')
  if (liveJeArchaeology) {
    const { CHANNEL, VERSION, createPw2LiveJeArchaeologyHandler } = require('./addons/pw2-jearchaeology')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveJeArchaeologyHandler
  }
  if (typeof liveEasyMagic !== 'boolean') throw new TypeError('Expected a boolean Easy Magic opt-in')
  if (liveEasyMagic) {
    const { CHANNEL, VERSION, createPw2LiveEasyMagicHandler } = require('./addons/pw2-easy-magic')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveEasyMagicHandler
  }
  if (typeof liveSimpleBedrock !== 'boolean') throw new TypeError('Expected a boolean SimpleBedrockModel opt-in')
  if (liveSimpleBedrock) {
    const { CHANNEL, VERSION, createPw2LiveSimpleBedrockHandler } = require('./addons/pw2-simplebedrock')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveSimpleBedrockHandler
  }
  if (typeof liveCreateAddition !== 'boolean') throw new TypeError('Expected a boolean CreateAddition opt-in')
  if (liveCreateAddition) {
    const { CHANNEL, VERSION, createPw2LiveCreateAdditionHandler } = require('./addons/pw2-createaddition')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2LiveCreateAdditionHandler
  }
  if (typeof liveBountifulBoardSelect !== 'boolean') throw new TypeError('Expected a boolean Bountiful board selection opt-in')
  if (liveBountifulBoardSelect) {
    const { CHANNEL, VERSION, createPw2BountifulBoardSelectHandler } = require('./addons/pw2-bountiful-board')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2BountifulBoardSelectHandler
  }
  if (typeof liveSmallServerConfigs !== 'boolean') throw new TypeError('Expected a boolean PW2 server config opt-in')
  if (typeof liveInventorySorterPassive !== 'boolean') throw new TypeError('Expected a boolean Inventory Sorter no-input opt-in')
  if (liveInventorySorterPassive) {
    if (!liveSmallServerConfigs) throw new Error('Inventory Sorter requires the typed stock server configuration')
    const { CHANNEL, VERSION, createPw2InventorySorterPassiveHandler } = require('./addons/pw2-inventory-sorter-passive')
    channels[CHANNEL] = VERSION
    factories[CHANNEL] = createPw2InventorySorterPassiveHandler
  }
  const config = liveSmallServerConfigs ? require('./addons/pw2-small-server-configs').createPw2SmallServerConfigs() : null
  const hasPlay = Object.keys(channels).length !== 0
  return Object.freeze({
    profile: Object.freeze({
      identity: 'pw2-9.3.0-login-candidate',
      ...(config ? config.profile : {}),
      ...(hasPlay && { channels: Object.freeze(channels) }),
      loginOnly: Object.freeze({ [mapping.CHANNEL]: mapping.VERSION, [tweaks.CHANNEL]: tweaks.VERSION })
    }),
    handlers: Object.freeze({
      ...(config ? config.handlers : {}),
      ...(hasPlay && { channels: Object.freeze(factories) }),
      loginOnly: Object.freeze({
        [mapping.CHANNEL]: mapping.createPw2TaCzEntityMappingSession,
        [tweaks.CHANNEL]: tweaks.createPw2TaczTweaksEarlyLogin
      })
    })
  })
}

module.exports = { createPw2CandidateProfile, verifyPw2CandidateInventory }
