'use strict'

const { Resolver } = require('node:dns/promises')
const { isIP } = require('node:net')
const { randomInt } = require('node:crypto')

const hostname = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.?$/i
const isPort = port => Number.isSafeInteger(port) && port > 0 && port <= 65535
const missingRecords = new Set(['ENOTFOUND', 'ENODATA'])

function selectSrv (records, random = randomInt) {
  if (!Array.isArray(records)) throw new Error('Invalid Minecraft SRV answer.')
  if (!records.length) return null
  if (records.length === 1 && (records[0]?.name === '.' || records[0]?.name === '')) {
    throw new Error('Minecraft service is unavailable according to DNS.')
  }
  const isShort = number => Number.isInteger(number) && number >= 0 && number <= 65535
  for (const record of records) {
    if (!record || typeof record.name !== 'string' || !hostname.test(record.name) ||
        !isPort(record.port) || !isShort(record.priority) || !isShort(record.weight)) {
      throw new Error('Invalid Minecraft SRV record.')
    }
  }
  const priority = records.reduce((p, r) => Math.min(p, r.priority), 65535)
  const candidates = records.filter(r => r.priority === priority)
  const weight = candidates.reduce((sum, r) => sum + r.weight, 0)
  let offset = weight ? random(weight) : 0
  const selected = weight === 0
    ? candidates[random(candidates.length)]
    : candidates.find(r => {
      offset -= r.weight
      return offset < 0
    })
  return { host: selected.name, port: selected.port }
}

async function resolveEndpoint (host, port, { srv, resolveSrv, signal }) {
  const direct = { host, port }
  if (!srv || isIP(host) || /^localhost\.?$/i.test(host)) return direct
  if (!hostname.test(host)) throw new Error('Invalid Minecraft hostname.')
  const resolver = resolveSrv ? null : new Resolver({ timeout: 1000, tries: 2 })
  const lookup = resolveSrv ?? (name => resolver.resolveSrv(name))
  const cancel = () => resolver?.cancel()
  signal?.throwIfAborted()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const records = await lookup('_minecraft._tcp.' + host)
    signal?.throwIfAborted()
    return selectSrv(records) ?? direct
  } catch (err) {
    signal?.throwIfAborted()
    if (missingRecords.has(err.code)) return direct
    throw err
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}

module.exports = { resolveEndpoint, selectSrv }
