/*
Reading a LevelDB that Chromium keeps (its Local Storage, for main/siteData.js) while it's open: its files as
they are on disk, each key's newest entry winning by its sequence number, read-only. Just the parts of the
format needed: the tables (*.ldb: their index, their blocks, Snappy-compressed or not, keys sharing their
beginnings) and the log (*.log: its 32 KB blocks of record pieces, put together into write batches).

  levelDBRead.entries(dir, prefix) -> Promise<Map<key, Buffer>>: the live keys starting with prefix (latin1),
  and their values; a key whose newest entry deletes it isn't there.
*/

const levelDBRead = {
  varint: function (b, i) {
    let value = 0
    let scale = 1
    for (let n = 0; n < 10 && i < b.length; n++, i++) {
      value += (b[i] & 0x7f) * scale
      scale *= 128
      if (!(b[i] & 0x80)) return { value, next: i + 1 }
    }
    throw new Error('bad varint')
  },

  // Snappy's block format: the length, then literals and copies of what came before
  snappy: function (src) {
    let { value: length, next: i } = levelDBRead.varint(src, 0)
    const out = Buffer.alloc(length)
    let o = 0
    while (i < src.length) {
      const tag = src[i++]
      const kind = tag & 3
      if (kind === 0) {
        let len = tag >> 2
        if (len >= 60) {
          const extra = len - 59
          len = 0
          for (let k = 0; k < extra; k++) len |= src[i + k] << (8 * k)
          i += extra
        }
        len += 1
        src.copy(out, o, i, i + len)
        i += len
        o += len
        continue
      }
      let len, offset
      if (kind === 1) {
        len = ((tag >> 2) & 7) + 4
        offset = ((tag >> 5) << 8) | src[i++]
      } else if (kind === 2) {
        len = (tag >> 2) + 1
        offset = src.readUInt16LE(i)
        i += 2
      } else {
        len = (tag >> 2) + 1
        offset = src.readUInt32LE(i)
        i += 4
      }
      if (!offset || offset > o) throw new Error('bad snappy copy')
      // byte by byte: a copy may overlap what it's making
      for (let k = 0; k < len; k++, o++) out[o] = out[o - offset]
    }
    return out
  },

  // a table's block at a handle: [data][1 byte: 0 plain, 1 Snappy][4 bytes checksum]
  block: function (file, offset, size) {
    const data = file.subarray(offset, offset + size)
    const type = file[offset + size]
    if (type === 0) return data
    if (type === 1) return levelDBRead.snappy(data)
    throw new Error('unknown block compression ' + type)
  },

  // a block's entries: each key shares a beginning with the one before it; restart points at the end
  eachInBlock: function (block, fn) {
    const restarts = block.readUInt32LE(block.length - 4)
    const end = block.length - 4 - 4 * restarts
    let i = 0
    let key = Buffer.alloc(0)
    while (i < end) {
      const shared = levelDBRead.varint(block, i)
      const unshared = levelDBRead.varint(block, shared.next)
      const valueLength = levelDBRead.varint(block, unshared.next)
      const keyStart = valueLength.next
      key = Buffer.concat([key.subarray(0, shared.value), block.subarray(keyStart, keyStart + unshared.value)])
      const valueStart = keyStart + unshared.value
      fn(key, block.subarray(valueStart, valueStart + valueLength.value))
      i = valueStart + valueLength.value
    }
  },

  // a table: the index (at the footer's handle) leads to each data block; a key's last 8 bytes are its sequence
  // number and whether it was put (1) or deleted (0)
  readTable: function (file, prefix, found) {
    if (file.length < 48) return
    const footer = file.subarray(file.length - 48)
    if (footer.readUInt32LE(40) !== 0x8b80fb57 || footer.readUInt32LE(44) !== 0xdb477524) throw new Error('not a table')
    const meta = levelDBRead.varint(footer, 0)
    const metaSize = levelDBRead.varint(footer, meta.next)
    const index = levelDBRead.varint(footer, metaSize.next)
    const indexSize = levelDBRead.varint(footer, index.next)
    levelDBRead.eachInBlock(levelDBRead.block(file, index.value, indexSize.value), function (lastKey, handle) {
      const at = levelDBRead.varint(handle, 0)
      const size = levelDBRead.varint(handle, at.next)
      levelDBRead.eachInBlock(levelDBRead.block(file, at.value, size.value), function (key, value) {
        if (key.length < 8) return
        const user = key.toString('latin1', 0, key.length - 8)
        if (!user.startsWith(prefix)) return
        const low = key.readUInt32LE(key.length - 8)
        const high = key.readUInt32LE(key.length - 4)
        const sequence = high * 2 ** 24 + Math.floor(low / 256)
        levelDBRead.note(found, user, sequence, (low & 0xff) === 1 ? Buffer.from(value) : null)
      })
    })
  },

  // the log: 32 KB blocks of records ([checksum 4][length 2][1 whole, 2 first, 3 middle, 4 last]), whole ones
  // being write batches ([sequence 8][count 4], then each: [1 put: key, value] or [0 delete: key])
  readLog: function (file, prefix, found) {
    const BLOCK = 32768
    let pieces = []
    for (let blockStart = 0; blockStart < file.length; blockStart += BLOCK) {
      let i = blockStart
      const blockEnd = Math.min(blockStart + BLOCK, file.length)
      while (i + 7 <= blockEnd) {
        const length = file.readUInt16LE(i + 4)
        const type = file[i + 6]
        if (type === 0 && length === 0) break
        const data = file.subarray(i + 7, i + 7 + length)
        i += 7 + length
        if (type === 1) levelDBRead.readBatch(data, prefix, found)
        else if (type === 2) pieces = [data]
        else if (type === 3) pieces.push(data)
        else if (type === 4) {
          pieces.push(data)
          levelDBRead.readBatch(Buffer.concat(pieces), prefix, found)
          pieces = []
        }
      }
    }
  },
  readBatch: function (batch, prefix, found) {
    if (batch.length < 12) return
    let sequence = batch.readUInt32LE(4) * 2 ** 32 + batch.readUInt32LE(0)
    const count = batch.readUInt32LE(8)
    let i = 12
    for (let n = 0; n < count && i < batch.length; n++, sequence++) {
      const type = batch[i++]
      const keyLength = levelDBRead.varint(batch, i)
      const key = batch.toString('latin1', keyLength.next, keyLength.next + keyLength.value)
      i = keyLength.next + keyLength.value
      let value = null
      if (type === 1) {
        const valueLength = levelDBRead.varint(batch, i)
        value = Buffer.from(batch.subarray(valueLength.next, valueLength.next + valueLength.value))
        i = valueLength.next + valueLength.value
      }
      if (key.startsWith(prefix)) levelDBRead.note(found, key, sequence, value)
    }
  },

  // the newest entry for a key wins, wherever it was found
  note: function (found, key, sequence, value) {
    const had = found.get(key)
    if (!had || had.sequence < sequence) found.set(key, { sequence, value })
  },

  entries: async function (dir, prefix) {
    const found = new Map()
    let names = []
    try {
      names = (await fs.promises.readdir(dir)).filter(n => /^\d+\.(log|ldb)$/.test(n))
    } catch (e) {
      return new Map()
    }
    for (const name of names) {
      try {
        const file = await fs.promises.readFile(path.join(dir, name))
        if (name.endsWith('.ldb')) levelDBRead.readTable(file, prefix, found)
        else levelDBRead.readLog(file, prefix, found)
      } catch (e) {
        // a file being written as it's read, or one not understood: the rest still count
      }
    }
    const live = new Map()
    found.forEach((entry, key) => { if (entry.value) live.set(key, entry.value) })
    return live
  }
}
