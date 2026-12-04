'use strict'
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createRequire } = require('node:module')
const TOML = createRequire(require.resolve('../client/package.json'))('@iarna/toml')
const names = ['copycats', 'create', 'curios', 'jei', 'railways', 'sophisticatedbackpacks', 'tetrawear', 'voicechat']
function shape (obj) {
  if (Array.isArray(obj)) {
    if (obj.some(value => typeof value !== 'string')) throw new Error('Unrecognized local array type')
    return 'strings'
  }
  if (obj && Object.getPrototypeOf(obj) === Object.prototype) {
    return Object.fromEntries(Object.keys(obj).sort().map(key => [key, shape(obj[key])]))
  }
  const type = typeof obj
  if (type !== 'boolean' && type !== 'number' && type !== 'string') throw new Error('Unrecognized local scalar type')
  return type
}
if (require.main === module) {
  if (process.argv.length !== 3) throw new Error('Pass the fresh loopback fixture serverconfig directory')
  const out = Object.fromEntries(names.map(mod => {
    const basename = mod + '-server.toml'
    return [basename, shape(TOML.parse(readFileSync(join(process.argv[2], basename), 'utf8')))]
  }))
  process.stdout.write(JSON.stringify(out, null, 2) + '\n')
}
