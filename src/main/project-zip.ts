import { createHash } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync, writeFileSync } from 'node:fs'
import { crc32, inflateRawSync } from 'node:zlib'

// The synchronous document API must not allocate a buffer the size of the book.
// Chiyo writes STORE entries (the artwork is already PNG), reads STORE/DEFLATE,
// and uses ZIP64 when the directory or a member starts beyond the 32-bit range.
const max32 = 0xffffffff
const max16 = 0xffff
const maxMember = 1024 ** 3

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('工程压缩目录或内容损坏')
}

function memberSize(n: number) {
  if (n > maxMember) throw new Error('工程内单个文件超过 1 GiB')
  return n
}

function number64(data: Buffer, at: number) {
  const value = Number(data.readBigUInt64LE(at))
  check(Number.isSafeInteger(value))
  return value
}

function record(size: number, signature: number) {
  const header = Buffer.alloc(size)
  header.writeUInt32LE(signature)
  return header
}

export function writeProjectZip(path: string, entries: Iterable<[string, Uint8Array]>) {
  const out = openSync(path, 'wx')
  const hash = createHash('sha256')
  let position = 0
  const directory: Buffer[] = []
  function write(chunk: Uint8Array) {
    writeFileSync(out, chunk)
    hash.update(chunk)
    position += chunk.byteLength
  }
  try {
    for (const [name, bytes] of entries) {
      const offset = position
      const key = Buffer.from(name)
      const length = memberSize(bytes.length)
      check(key.length < max16)
      const local = record(30, 0x04034b50)
      local.writeUInt16LE(20, 4)
      local.writeUInt16LE(0x800, 6)
      local.writeUInt16LE(33, 12) // 1980-01-01. Stable ZIPs for unchanged projects.
      local.writeUInt32LE(crc32(bytes), 14)
      local.writeUInt32LE(length, 18)
      local.writeUInt32LE(length, 22)
      local.writeUInt16LE(key.length, 26)
      write(local)
      write(key)
      write(bytes)

      const extra = offset >= max32 ? 12 : 0
      const central = record(46 + key.length + extra, 0x02014b50)
      central.writeUInt16LE(extra ? 45 : 20, 4)
      local.copy(central, 6, 4, 28)
      central.writeUInt16LE(extra, 30)
      central.writeUInt32LE(Math.min(offset, max32), 42)
      key.copy(central, 46)
      if (extra) {
        const start = 46 + key.length
        central.writeUInt16LE(45, 6)
        central.writeUInt16LE(1, start)
        central.writeUInt16LE(8, start + 2)
        central.writeBigUInt64LE(BigInt(offset), start + 4)
      }
      directory.push(central)
    }
    const start = position
    for (const row of directory) write(row)
    const size = position - start
    const count = directory.length
    if (start >= max32 || size >= max32 || count >= max16) {
      const end = record(56, 0x06064b50)
      end.writeBigUInt64LE(44n, 4)
      end.writeUInt16LE(45, 12)
      end.writeUInt16LE(45, 14)
      end.writeBigUInt64LE(BigInt(count), 24)
      end.writeBigUInt64LE(BigInt(count), 32)
      end.writeBigUInt64LE(BigInt(size), 40)
      end.writeBigUInt64LE(BigInt(start), 48)
      const locator = record(20, 0x07064b50)
      locator.writeBigUInt64LE(BigInt(position), 8)
      locator.writeUInt32LE(1, 16)
      write(end)
      write(locator)
    }
    const footer = record(22, 0x06054b50)
    footer.writeUInt16LE(Math.min(count, max16), 8)
    footer.writeUInt16LE(Math.min(count, max16), 10)
    footer.writeUInt32LE(Math.min(size, max32), 12)
    footer.writeUInt32LE(Math.min(start, max32), 16)
    write(footer)
    return hash.digest('hex')
  } finally {
    closeSync(out)
  }
}

interface Member {
  offset: number
  packed: number
  size: number
  method: number
  crc: number
}

function parseMember(header: Buffer, extra: Buffer) {
  const entry: Member = {
    offset: header.readUInt32LE(42),
    packed: header.readUInt32LE(20),
    size: header.readUInt32LE(24),
    method: header.readUInt16LE(10),
    crc: header.readUInt32LE(16),
  }
  // Only fields with a saturated 32-bit counterpart occur in a ZIP64 extra field.
  for (let p = 0; p + 4 <= extra.length;) {
    const type = extra.readUInt16LE(p)
    const end = p + 4 + extra.readUInt16LE(p + 2)
    check(end <= extra.length)
    if (type === 1) {
      let i = p + 4
      for (const key of ['size', 'packed', 'offset'] as const) {
        if (entry[key] !== max32) continue
        check(i + 8 <= end)
        entry[key] = number64(extra, i)
        i += 8
      }
      break
    }
    p = end
  }
  memberSize(entry.size)
  memberSize(entry.packed)
  check((header.readUInt16LE(8) & 1) === 0 && (entry.method === 0 || entry.method === 8))
  check(entry.method !== 0 || entry.size === entry.packed)
  return entry
}

// Read the directory first. Only the manifest and its exact declared paths are
// read. Archive paths are never used as filesystem destinations.
export function withProjectZip<T>(
  path: string,
  visit: (read: (name: string) => Buffer | undefined) => T,
): T {
  const fd = openSync(path, 'r')
  try {
    const length = fstatSync(fd).size
    const read = (pos: number, n: number) => {
      check(pos >= 0 && n >= 0 && pos + n <= length)
      const bytes = Buffer.allocUnsafe(n)
      for (let filled = 0; filled < n;) {
        const got = readSync(fd, bytes, filled, n - filled, pos + filled)
        check(got > 0)
        filled += got
      }
      return bytes
    }
    const start = Math.max(0, length - max16 - 22)
    const tail = read(start, length - start)
    let end = tail.length - 22
    while (
      end >= 0 &&
      (tail.readUInt32LE(end) !== 0x06054b50 ||
        end + 22 + tail.readUInt16LE(end + 20) !== tail.length)
    )
      end--
    check(end >= 0 && tail.readUInt32LE(end + 4) === 0)
    let count = tail.readUInt16LE(end + 10)
    let size = tail.readUInt32LE(end + 12)
    let offset = tail.readUInt32LE(end + 16)
    if (offset === max32 || size === max32 || count === max16) {
      const locator = read(start + end - 20, 20)
      check(locator.readUInt32LE() === 0x07064b50 && locator.readUInt32LE(16) === 1)
      const footer = read(number64(locator, 8), 56)
      check(footer.readUInt32LE() === 0x06064b50 && footer.readBigUInt64LE(16) === 0n)
      count = number64(footer, 32)
      size = number64(footer, 40)
      offset = number64(footer, 48)
    }
    check(offset + size <= start + end && count * 46 <= size)
    const members = new Map<string, Member>()
    let pos = offset
    for (let i = 0; i < count; i++) {
      const header = read(pos, 46)
      check(header.readUInt32LE() === 0x02014b50)
      const n = header.readUInt16LE(28)
      const e = header.readUInt16LE(30)
      const name = read(pos + 46, n).toString()
      if (
        name === 'project.json' ||
        /^(assets|fonts)\/[a-f0-9-]{36}\.(png|ttf|otf|woff2)$/.test(name)
      ) {
        check(!members.has(name))
        members.set(name, parseMember(header, read(pos + 46 + n, e)))
      }
      pos += 46 + n + e + header.readUInt16LE(32)
      check(pos <= offset + size)
    }
    return visit((name) => {
      const entry = members.get(name)
      if (!entry) return
      const local = read(entry.offset, 30)
      const n = local.readUInt16LE(26)
      check(local.readUInt32LE() === 0x04034b50 && local.readUInt16LE(8) === entry.method)
      check(read(entry.offset + 30, n).toString() === name)
      const from = entry.offset + 30 + n + local.readUInt16LE(28)
      check(from + entry.packed <= offset)
      const payload = read(from, entry.packed)
      const data =
        entry.method === 8
          ? inflateRawSync(payload, { maxOutputLength: Math.max(1, entry.size) })
          : payload
      check(data.length === entry.size && crc32(data) === entry.crc)
      return data
    })
  } finally {
    closeSync(fd)
  }
}
