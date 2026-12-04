'use strict'
// Read-only status inventory for the local fixture, not a login.
const { createRequire } = require('node:module')
const requireClient = createRequire(require.resolve('../client/package.json'))
const { ping } = requireClient('minecraft-protocol')
const { decodePackedStatus } = require('./status-inventory')

const port = Number(process.argv[2] ?? 25573)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Use a valid loopback server port')
  process.exit(2)
}
ping({ host: '127.0.0.1', port, version: '1.20.1', closeTimeout: 5000, noPongTimeout: 4000 }, (err, response) => {
  if (err) { console.error(err.message); process.exitCode = 1; return }
  const forge = response.forgeData
  if (!forge) { console.error('Status has no Forge data'); process.exitCode = 1; return }
  try {
    const inventory = decodePackedStatus(forge.d)
    const result = {
      protocol: response.version?.protocol,
      fml: forge.fmlNetworkVersion,
      truncated: inventory.truncated,
      modCount: inventory.mods.length,
      mods: process.argv.includes('--include-mods') ? inventory.mods : undefined,
      channelsWithFlag: inventory.channels.filter(c => c.required).length,
      channelsWithoutFlag: inventory.channels.filter(c => !c.required).length,
      channels: inventory.channels.sort((a, b) => a.name.localeCompare(b.name))
    }
    console.log(JSON.stringify(result, null, 2))
  } catch (error) { console.error(error.message); process.exitCode = 1 }
})
