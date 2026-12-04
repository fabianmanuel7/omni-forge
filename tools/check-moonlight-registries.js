'use strict'
const { readFileSync, statSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { createRequire } = require('node:module')
const requireClient = createRequire(require.resolve('../client/package.json'))
const { parseUncompressed } = requireClient('prismarine-nbt')
const { decodeMoonlightRegistry, SOFT, MARKERS } = require('../client/addons/moonlight-datapack-registries')
const file = process.argv[2]
if (!file || statSync(file).size > 16 * 1024 * 1024) throw new Error('Expected bounded local login-registry fixture')
const bytes = readFileSync(file)
const nbt = parseUncompressed(bytes)
const results = Object.fromEntries([SOFT, MARKERS].map(key => [key, decodeMoonlightRegistry(nbt, key).byId.size]))
console.log(JSON.stringify({ event: 'moonlight_datapack_registries_decoded', entries: results,
  fixtureSha256: createHash('sha256').update(bytes).digest('hex') }))
