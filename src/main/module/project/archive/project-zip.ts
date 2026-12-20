/** 读写支持大文件的工程 ZIP，检查成员长度、偏移和归档边界。 */
import { createHash } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync, writeFileSync } from 'node:fs'
import { crc32, inflateRawSync } from 'node:zlib'

import { fileLimits } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'

// 同步接口需要限制内存。PNG 已压缩，写入时直接存储，读取时兼容 STORE 和 DEFLATE。目录或成员偏移超出 32 位时使用 ZIP64。
const max32 = 0xffffffff
const max16 = 0xffff

const check = ({ isValid }: { isValid: boolean }): void => {
  if (!isValid) {
    throw new UserIssue('工程压缩目录或内容损坏')
  }
}

const memberSize = (n: number) => {
  if (n > fileLimits.archiveMemberBytes) {
    throw new UserIssue('工程内单个文件超过 ' + fileLimits.archiveMemberBytes / 1024 ** 3 + ' GiB')
  }
  return n
}

const number64 = (data: Buffer, at: number) => {
  const value = Number(data.readBigUInt64LE(at))
  check({ isValid: Number.isSafeInteger(value) })
  return value
}

const record = (size: number, signature: number) => {
  const header = Buffer.alloc(size)
  header.writeUInt32LE(signature)
  return header
}

/**
 * 将工程文件和资源条目写入 ZIP 归档。
 * @example writeProjectZip(path, entries)
 */
export const writeProjectZip = (path: string, entries: Iterable<[string, Uint8Array]>) => {
  const out = openSync(path, 'wx')
  const hash = createHash('sha256')
  let position = 0
  const directory: Buffer[] = []
  const write = (chunk: Uint8Array) => {
    writeFileSync(out, chunk)
    hash.update(chunk)
    position += chunk.byteLength
  }
  try {
    for (const [name, bytes] of entries) {
      const offset = position
      const key = Buffer.from(name)
      const length = memberSize(bytes.length)
      check({ isValid: key.length < max16 })
      const local = record(30, 0x04034b50)
      local.writeUInt16LE(20, 4)
      local.writeUInt16LE(0x800, 6)
      local.writeUInt16LE(33, 12) // 固定为 1980-01-01，保证工程未改动时导出的 ZIP 内容稳定。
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
    for (const row of directory) {
      write(row)
    }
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

type Member = {
  offset: number
  packed: number
  size: number
  method: number
  crc: number
}

const parseMember = (header: Buffer, extra: Buffer) => {
  const entry: Member = {
    offset: header.readUInt32LE(42),
    packed: header.readUInt32LE(20),
    size: header.readUInt32LE(24),
    method: header.readUInt16LE(10),
    crc: header.readUInt32LE(16),
  }
  // 只有对应的 32 位字段达到上限时，ZIP64 扩展才包含该字段的实际值。
  for (let p = 0; p + 4 <= extra.length;) {
    const type = extra.readUInt16LE(p)
    const end = p + 4 + extra.readUInt16LE(p + 2)
    check({ isValid: end <= extra.length })
    if (type === 1) {
      let i = p + 4
      for (const key of ['size', 'packed', 'offset'] as const) {
        if (entry[key] !== max32) {
          continue
        }
        check({ isValid: i + 8 <= end })
        entry[key] = number64(extra, i)
        i += 8
      }
      break
    }
    p = end
  }
  memberSize(entry.size)
  memberSize(entry.packed)
  check({
    isValid: (header.readUInt16LE(8) & 1) === 0 && (entry.method === 0 || entry.method === 8),
  })
  check({ isValid: entry.method !== 0 || entry.size === entry.packed })
  return entry
}

// 先读中央目录，只取清单及其明确声明的路径。归档路径不能直接当作本机写入位置。
/**
 * 在归档打开期间提供条目读取方法，访问结束后关闭归档。
 * @example withProjectZip(path, visit)
 */
export const withProjectZip = <T>(
  path: string,
  visit: (read: (name: string) => Buffer | undefined) => T,
): T => {
  const fd = openSync(path, 'r')
  try {
    const length = fstatSync(fd).size
    const read = (pos: number, n: number) => {
      check({ isValid: pos >= 0 && n >= 0 && pos + n <= length })
      const bytes = Buffer.allocUnsafe(n)
      for (let filled = 0; filled < n;) {
        const got = readSync(fd, bytes, filled, n - filled, pos + filled)
        check({ isValid: got > 0 })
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
    ) {
      end--
    }
    check({ isValid: end >= 0 && tail.readUInt32LE(end + 4) === 0 })
    let count = tail.readUInt16LE(end + 10)
    let size = tail.readUInt32LE(end + 12)
    let offset = tail.readUInt32LE(end + 16)
    if (offset === max32 || size === max32 || count === max16) {
      const locator = read(start + end - 20, 20)
      check({ isValid: locator.readUInt32LE() === 0x07064b50 && locator.readUInt32LE(16) === 1 })
      const footer = read(number64(locator, 8), 56)
      check({ isValid: footer.readUInt32LE() === 0x06064b50 && footer.readBigUInt64LE(16) === 0n })
      count = number64(footer, 32)
      size = number64(footer, 40)
      offset = number64(footer, 48)
    }
    check({ isValid: offset + size <= start + end && count * 46 <= size })
    const members = new Map<string, Member>()
    let pos = offset
    for (let i = 0; i < count; i++) {
      const header = read(pos, 46)
      check({ isValid: header.readUInt32LE() === 0x02014b50 })
      const n = header.readUInt16LE(28)
      const e = header.readUInt16LE(30)
      const name = read(pos + 46, n).toString()
      if (
        name === 'project.json' ||
        /^(assets|fonts)\/[a-f0-9-]{36}\.(png|ttf|otf|woff2)$/.test(name)
      ) {
        check({ isValid: !members.has(name) })
        members.set(name, parseMember(header, read(pos + 46 + n, e)))
      }
      pos += 46 + n + e + header.readUInt16LE(32)
      check({ isValid: pos <= offset + size })
    }
    return visit((name) => {
      const entry = members.get(name)
      if (!entry) return
      const local = read(entry.offset, 30)
      const n = local.readUInt16LE(26)
      check({
        isValid: local.readUInt32LE() === 0x04034b50 && local.readUInt16LE(8) === entry.method,
      })
      check({ isValid: read(entry.offset + 30, n).toString() === name })
      const from = entry.offset + 30 + n + local.readUInt16LE(28)
      check({ isValid: from + entry.packed <= offset })
      const payload = read(from, entry.packed)
      const data =
        entry.method === 8
          ? inflateRawSync(payload, { maxOutputLength: Math.max(1, entry.size) })
          : payload
      check({ isValid: data.length === entry.size && crc32(data) === entry.crc })
      return data
    })
  } finally {
    closeSync(fd)
  }
}
