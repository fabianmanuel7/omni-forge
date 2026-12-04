'use strict'

const TOML = require('@iarna/toml')
const UTF8 = new TextDecoder('utf-8', { fatal: true })
const BOOL = ['removeErroringBlockEntities', 'removeErroringEntities', 'fullBoundingBoxLadders',
  'advertiseDedicatedServerToLan', 'useItemWithDurationZero']
const CHANCE = ['zombieBaseSummonChance', 'zombieBabyChance']

function parseForgeServerConfig (data) {
  if (!Buffer.isBuffer(data) || data.length > 65536) throw new Error('Forge config exceeds the supported size')
  const parsed = TOML.parse(UTF8.decode(data))
  if (Object.keys(parsed).length !== 1 || !parsed.server || typeof parsed.server !== 'object') {
    throw new Error('Unexpected Forge config sections')
  }
  const { server } = parsed
  if (Object.keys(server).length !== BOOL.length + CHANCE.length + 1 ||
      BOOL.some(key => typeof server[key] !== 'boolean') ||
      CHANCE.some(key => typeof server[key] !== 'number' || !(server[key] >= 0 && server[key] <= 1)) ||
      typeof server.permissionHandler !== 'string' || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(server.permissionHandler)) {
    throw new Error('Unsupported Forge server configuration')
  }
  // Settings have no client-side action for the passive runtime. Retain the
  // full validated values in session state, never write server files locally.
  return Object.freeze({ ...server })
}

module.exports = { parseForgeServerConfig }
