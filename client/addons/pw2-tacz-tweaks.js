'use strict'

const { Reader, RESOURCE } = require('../codecs')

const CHANNEL = 'tacztweaks:handshake'
const VERSION = '2.15'
const MAX_CONFIG_FRAME_BYTES = 4096

// This is a positional config format, not a self-describing map. The schema
// must follow the exact 2.15.0 writer order verified by the disposable probe.
const bools = (prefix, names) => names.map(name => [prefix + '.' + name, 'bool'])
const SCHEMA = [
  ...bools('gun', [
    'shootWhileSprinting', 'sprintWhileReloading', 'reloadWhileShooting', 'reloadDiscardsMagazine'
  ]),
  ['gun.reloadDiscardsMagazineExclusions', 'ids'],
  ...bools('gun', ['fireSelectWhileShooting', 'disableUnderwater', 'allowUnload', 'unloadBulletInBarrel']),
  ...[
    'damage', 'playerDamage', 'headshot', 'playerHeadshot', 'armorIgnore', 'speed', 'gravity',
    'friction', 'aimTime', 'inaccuracy', 'standInaccuracy', 'aimInaccuracy', 'moveInaccuracy',
    'sneakInaccuracy', 'crawlInaccuracy', 'rpm', 'verticalRecoil', 'horizontalRecoil',
    'aimVerticalRecoil', 'aimHorizontalRecoil', 'crawlVerticalRecoil', 'crawlHorizontalRecoil'
  ].flatMap(key => [
    ['modifiers.' + key + '.addend', 'double'],
    ['modifiers.' + key + '.multiplier', 'double'],
    ['modifiers.' + key + '.function', 'empty']
  ]),
  ...bools('crawl', ['enabled']),
  ...bools('compat', ['firstAidCompat', 'lsoCompat', 'vsCollisionCompat', 'vsExplosionCompat', 'mtsFix']),
  ...bools('tweaks', [
    'audibleFirstPersonGunSounds', 'forceFirstPersonShootingSound', 'betterInaccuracy', 'betterGunTilt',
    'bulletProtection', 'endermenEvadeBullets', 'disableRefitOnAdventure', 'infiniteAmmoDisablesConsumption'
  ]),
  ...bools('debug', ['bulletInteractions', 'bulletParticles', 'bulletSounds', 'meleeInteractions'])
]

function readField (reader, type) {
  switch (type) {
    case 'bool': return reader.bool()
    case 'double': {
      const value = reader.take(8).readDoubleBE()
      if (!Number.isFinite(value)) throw new Error('Invalid Tweaks config number')
      return value
    }
    case 'ids': return Object.freeze(reader.list(r => {
      // ResourceLocation is ASCII; unlike a UTF-8 decoder, Latin-1 does
      // not normalize an unexpected BOM away before checking the wire name.
      const name = r.bytes(512).toString('latin1')
      if (!RESOURCE.test(name)) throw new Error('Invalid Tweaks resource location')
      return name
    }, 64))
    case 'empty': {
      // The original mod can apply custom formulas. This limited client cannot.
      // Do not interpret, persist, log, or silently drop non-stock formulas.
      if (reader.count(4096) !== 0) throw new Error('Unsupported Tweaks config formula')
      return ''
    }
    default: throw new Error('Unsupported Tweaks config field')
  }
}

function decodePw2TaczTweaksConfig (payload) {
  if (!Buffer.isBuffer(payload) || payload.length < 5 || payload.length > MAX_CONFIG_FRAME_BYTES) {
    throw new Error('Invalid Tweaks config frame length')
  }
  const r = new Reader(payload)
  if (r.byte() !== 0) throw new Error('Unexpected Tweaks config discriminator')
  const length = r.take(4).readInt32BE()
  if (length !== payload.length - 5) throw new Error('Invalid Tweaks config body length')
  const snapshot = Object.create(null)
  for (const [key, type] of SCHEMA) snapshot[key] = readField(r, type)
  r.finish()
  return Object.freeze(snapshot)
}

function createPw2TaczTweaksEarlyLogin (applySnapshot) {
  if (typeof applySnapshot !== 'function') throw new TypeError('Tweaks config requires a local application sink')
  return Object.freeze({
    version: VERSION,
    reply: 'none',
    maxBytes: MAX_CONFIG_FRAME_BYTES,
    decode (payload) {
      applySnapshot(decodePw2TaczTweaksConfig(payload))
    }
  })
}

module.exports = {
  CHANNEL, VERSION, MAX_CONFIG_FRAME_BYTES, decodePw2TaczTweaksConfig, createPw2TaczTweaksEarlyLogin
}
