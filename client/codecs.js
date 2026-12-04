'use strict'

const UTF8 = new TextDecoder('utf-8', { fatal: true })
const MAX_PACKET = 1024 * 1024
const RESOURCE = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/

class Reader {
  constructor (buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length > MAX_PACKET) throw new Error('Invalid packet length')
    this.buffer = buffer
    this.pos = 0
  }
  count (limit = 4096) {
    let val = 0
    for (let i = 0; i < 5; i++) {
      const b = this.byte()
      val += (b & 127) * (2 ** (i * 7))
      if (!(b & 128)) {
        if (val > limit || (i > 0 && b === 0)) throw new Error('Invalid VarInt value')
        return val
      }
    }
    throw new Error('Oversized VarInt')
  }
  byte () {
    if (this.pos >= this.buffer.length) throw new Error('Unexpected end of packet')
    return this.buffer[this.pos++]
  }
  bool () {
    const n = this.byte()
    if (n !== 0 && n !== 1) throw new Error('Invalid boolean')
    return n === 1
  }
  take (n) {
    if (this.pos + n > this.buffer.length) throw new Error('Unexpected end of packet')
    const v = this.buffer.subarray(this.pos, this.pos + n)
    this.pos += n
    return v
  }
  bytes (limit = MAX_PACKET) { return this.take(this.count(limit)) }
  string (limit = 1024) { return UTF8.decode(this.bytes(limit)) }
  resource () {
    const name = this.string(512)
    if (!RESOURCE.test(name)) throw new Error('Invalid resource location')
    return name
  }
  list (read, limit = 4096) {
    const n = this.count(limit)
    return Array.from({ length: n }, () => read(this))
  }
  names () { return this.list(r => r.resource()) }
  finish () {
    if (this.pos !== this.buffer.length) throw new Error('Unexpected trailing packet data')
  }
  rest () { return this.take(this.buffer.length - this.pos) }
}

function integer (n) {
  if (!Number.isSafeInteger(n) || n < 0 || n > 0x7fffffff) throw new Error('Invalid VarInt value')
  const b = []
  while (n > 127) {
    b.push((n & 127) | 128)
    n >>>= 7
  }
  b.push(n)
  return Buffer.from(b)
}

const bytes = b => Buffer.concat([integer(b.length), b])
const str = s => bytes(Buffer.from(s, 'utf8'))
const list = (values, encode) => Buffer.concat([integer(values.length), ...values.map(encode)])
const mapPairs = values => list(values, ([key, value]) => Buffer.concat([str(key), str(value)]))
const wrap = (channel, payload) => Buffer.concat([str(channel), bytes(payload)])

module.exports = { Reader, integer, str, list, mapPairs, wrap, RESOURCE, MAX_PACKET }
