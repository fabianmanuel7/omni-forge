'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'backpacked:play'
const VERSION = '1'
const MOD_SHA256 = '2b9b07d873fc3a913e6f259cd0e85c45999e1f1c03927a7202fbd4f7fb185d14'
const CATALOG_ID = 28
const ACK_ID = 27
const CATALOG_BYTES = 360

// The original 3.0.9 JAR embeds precisely these 15 stock definitions. A
// datapack with a different catalog needs a distinct profile.
const PATHS = [
  'bamboo_basket', 'cardboard_box', 'classic', 'cogwheel', 'end_crystal',
  'honey_jar', 'mini_chest', 'piglin_pack', 'rocket', 'sheep_plush',
  'standard', 'trash_can', 'turtle_shell', 'vintage', 'wandering_bag'
]
const IDS = Object.freeze(PATHS.map(path => 'backpacked:' + path))
const KEY_BYTES = IDS.map(id => Buffer.from(id, 'ascii'))
const COMPLETE = (1 << IDS.length) - 1

function decodePw2BackpackedCatalog (payload) {
  if (!Buffer.isBuffer(payload) || payload.length !== CATALOG_BYTES) throw new Error('Unexpected PW2 Backpacked catalog length')
  const r = new Reader(payload)
  if (r.byte() !== CATALOG_ID) throw new Error('Unexpected PW2 Backpacked catalog discriminator')
  if (r.count(IDS.length) !== IDS.length) throw new Error('Incomplete PW2 Backpacked stock catalog')

  let seen = 0
  let challenges = 0
  let errors = 0
  for (let row = 0; row < IDS.length; row++) {
    // Compare ASCII bytes to the known schema; a UTF-8 BOM, alias, or
    // rewritten namespace must not normalize into an accepted resource ID.
    const name = r.bytes(64)
    const key = KEY_BYTES.findIndex(bytes => name.equals(bytes))
    if (key < 0) throw new Error('Unknown PW2 Backpacked catalog ID')
    const bit = 1 << key
    if (seen & bit) throw new Error('Duplicate PW2 Backpacked catalog ID')
    seen |= bit
    if (r.bool()) challenges |= bit
    if (r.bool()) errors |= bit
  }
  r.finish()
  if (seen !== COMPLETE) throw new Error('Incomplete PW2 Backpacked stock catalog')

  // This headless catalog holds IDs and a challenge-presence marker, like
  // the metadata handed to ClientRegistry, not challenges or unlock state.
  // Keep wire errors distinct: the official ClientBackpack copy does not
  // import that flag. No raw payload, model object or world state is held.
  return Object.freeze({
    size: IDS.length,
    ids: IDS,
    lookup (id) {
      const key = IDS.indexOf(id)
      if (key < 0) return undefined
      const bit = 1 << key
      const name = PATHS[key]
      return Object.freeze({
        id,
        hasUnlockChallenge: Boolean(challenges & bit),
        serverMarkedError: Boolean(errors & bit),
        translationKey: 'backpack.backpacked.' + name,
        baseModel: 'backpacked:backpacked/' + name,
        strapsModel: 'backpacked:backpacked/' + name + '_straps'
      })
    }
  })
}

// This is an isolated login candidate only. Do not use it as a play handler,
// in the default profile, or as proof of modpack admission.
const catalogLogins = new WeakSet()
const isPw2BackpackedCatalogLogin = fn => catalogLogins.has(fn)

function createPw2BackpackedCatalogSession () {
  let catalog
  const handler = Object.freeze({
    version: VERSION,
    messages: 1,
    maxBytes: CATALOG_BYTES,
    maxReplyBytes: 1,
    login (payload) {
      if (catalog !== undefined) throw new Error('Repeated PW2 Backpacked catalog')
      const next = decodePw2BackpackedCatalog(payload)
      const response = Buffer.from([ACK_ID])
      catalog = next
      return response
    }
  })
  catalogLogins.add(handler.login)
  return Object.freeze({ handler,
    getCatalog: () => catalog
  })
}

module.exports = { CHANNEL, VERSION, MOD_SHA256, CATALOG_BYTES, decodePw2BackpackedCatalog, createPw2BackpackedCatalogSession, isPw2BackpackedCatalogLogin }
