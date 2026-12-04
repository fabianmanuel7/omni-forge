'use strict'
const { readFileSync, statSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { createRequire } = require('node:module')
const requireClient = createRequire(require.resolve('../client/package.json'))
const { parseUncompressed } = requireClient('prismarine-nbt')
const { decodeProjectileRegistry } = require('../client/addons/create-projectile-registry')
const file = process.argv[2]
if (!file || statSync(file).size > 16 * 1024 * 1024) throw new Error('Expected bounded local login-registry fixture')
const bytes = readFileSync(file)
const result = decodeProjectileRegistry(parseUncompressed(bytes, 'big'))
console.log(JSON.stringify({
  event: 'create_projectile_registry_decoded',
  count: result.byId.size,
  fallback: result.byName.get('create:fallback')?.id,
  vanillaPotato: result.byName.get('create:potato')?.definition?.items,
  fixtureSha256: createHash('sha256').update(bytes).digest('hex')
}))
