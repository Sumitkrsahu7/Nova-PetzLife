import fs from "fs";

export type CellValue = string | number | boolean | null;

export interface ParsedSheet {
  name: string;
  rows: CellValue[][];
}

function readOle2WorkbookStream(buf: Buffer): Buffer {
  // Verify OLE2 magic: D0 CF 11 E0 A1 B1 1A E1
  if (
    buf.length < 512 ||
    buf.readUInt32LE(0) !== 0xe011cfd0 ||
    buf.readUInt32LE(4) !== 0xe11ab1a1
  ) {
    throw new Error("Invalid OLE2 compound document header");
  }

  const sectorShift = buf.readUInt16LE(0x1e);
  const sectorSize = 1 << sectorShift;
  const miniSectorShift = buf.readUInt16LE(0x20);
  const miniSectorSize = 1 << miniSectorShift;
  const firstDirSector = buf.readInt32LE(0x30);
  const miniStreamCutoff = buf.readUInt32LE(0x38);
  const firstMiniFatSector = buf.readInt32LE(0x3c);
  const numMiniFatSectors = buf.readUInt32LE(0x40);
  const firstDifatSector = buf.readInt32LE(0x44);
  const numDifatSectors = buf.readUInt32LE(0x48);

  const sectorOffset = (sec: number) => 512 + sec * sectorSize;

  // Build FAT sector list from header DIFAT (109 entries at 0x4c) + DIFAT chain
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = buf.readInt32LE(0x4c + i * 4);
    if (s >= 0) fatSectors.push(s);
  }
  let difatSec = firstDifatSector;
  for (let d = 0; d < numDifatSectors && difatSec >= 0; d++) {
    const off = sectorOffset(difatSec);
    const perSec = sectorSize / 4 - 1;
    for (let i = 0; i < perSec; i++) {
      const s = buf.readInt32LE(off + i * 4);
      if (s >= 0) fatSectors.push(s);
    }
    difatSec = buf.readInt32LE(off + perSec * 4);
  }

  // Build FAT table
  const fat: number[] = [];
  for (const s of fatSectors) {
    const off = sectorOffset(s);
    for (let i = 0; i < sectorSize / 4; i++) {
      fat.push(buf.readInt32LE(off + i * 4));
    }
  }

  const readChain = (startSec: number, maxLen?: number): Buffer => {
    const chunks: Buffer[] = [];
    let cur = startSec;
    const seen = new Set<number>();
    while (cur >= 0 && cur < fat.length && !seen.has(cur)) {
      seen.add(cur);
      const off = sectorOffset(cur);
      chunks.push(buf.subarray(off, Math.min(buf.length, off + sectorSize)));
      cur = fat[cur];
    }
    const out = Buffer.concat(chunks);
    return maxLen !== undefined ? out.subarray(0, maxLen) : out;
  };

  // Read Directory entries
  const dirBuf = readChain(firstDirSector);
  let rootStart = -1;
  let rootSize = 0;
  let wbStart = -1;
  let wbSize = 0;

  for (let off = 0; off + 128 <= dirBuf.length; off += 128) {
    const nameLen = dirBuf.readUInt16LE(off + 0x40);
    const type = dirBuf.readUInt8(off + 0x42);
    if (type === 0 || nameLen < 2 || nameLen > 64) continue;
    const name = dirBuf
      .subarray(off, off + nameLen - 2)
      .toString("utf16le");
    const startSec = dirBuf.readInt32LE(off + 0x74);
    const size = dirBuf.readUInt32LE(off + 0x78);

    if (type === 5) {
      rootStart = startSec;
      rootSize = size;
    } else if (
      type === 2 &&
      (name === "Workbook" || name === "Book")
    ) {
      wbStart = startSec;
      wbSize = size;
    }
  }

  if (wbStart < 0) {
    throw new Error("Workbook stream not found inside XLS");
  }

  if (wbSize >= miniStreamCutoff) {
    return readChain(wbStart, wbSize);
  }

  // Mini-stream fallback
  const miniStream = readChain(rootStart, rootSize);
  const miniFatBuf =
    firstMiniFatSector >= 0 && numMiniFatSectors > 0
      ? readChain(firstMiniFatSector)
      : Buffer.alloc(0);
  const miniFat: number[] = [];
  for (let i = 0; i + 4 <= miniFatBuf.length; i += 4) {
    miniFat.push(miniFatBuf.readInt32LE(i));
  }
  const chunks: Buffer[] = [];
  let cur = wbStart;
  const seen = new Set<number>();
  while (cur >= 0 && cur < miniFat.length && !seen.has(cur)) {
    seen.add(cur);
    const off = cur * miniSectorSize;
    chunks.push(miniStream.subarray(off, off + miniSectorSize));
    cur = miniFat[cur];
  }
  return Buffer.concat(chunks).subarray(0, wbSize);
}

interface BiffRecord {
  id: number;
  data: Buffer;
  offset: number;
}

function readBiffRecords(stream: Buffer): BiffRecord[] {
  const recs: BiffRecord[] = [];
  let pos = 0;
  while (pos + 4 <= stream.length) {
    const id = stream.readUInt16LE(pos);
    const len = stream.readUInt16LE(pos + 2);
    const data = stream.subarray(pos + 4, Math.min(stream.length, pos + 4 + len));
    if (id === 0x003c && recs.length > 0) {
      // CONTINUE record: handled specially by SST, or append for others
      recs.push({ id, data, offset: pos });
    } else {
      recs.push({ id, data, offset: pos });
    }
    pos += 4 + len;
  }
  return recs;
}

function decodeRk(rk: number): number {
  const isDiv100 = (rk & 0x01) !== 0;
  const isInt = (rk & 0x02) !== 0;
  let val: number;
  if (isInt) {
    val = rk >> 2;
  } else {
    const tmp = Buffer.alloc(8);
    tmp.writeInt32LE(rk & 0xfffffffc, 4);
    val = tmp.readDoubleLE(0);
  }
  return isDiv100 ? val / 100 : val;
}

function parseSst(records: BiffRecord[], sstIdx: number): string[] {
  // Concatenate SST + subsequent CONTINUE records while tracking chunk boundaries
  const chunks: Buffer[] = [records[sstIdx].data];
  let idx = sstIdx + 1;
  while (idx < records.length && records[idx].id === 0x003c) {
    chunks.push(records[idx].data);
    idx++;
  }

  let chunkIdx = 0;
  let pos = 0;

  const ensureBytes = (n: number) => {
    while (pos >= chunks[chunkIdx].length) {
      chunkIdx++;
      pos = 0;
      if (chunkIdx >= chunks.length) return false;
    }
    return pos + n <= chunks[chunkIdx].length;
  };

  const readU8 = (): number => {
    ensureBytes(1);
    return chunks[chunkIdx].readUInt8(pos++);
  };
  const readU16 = (): number => {
    const b0 = readU8();
    const b1 = readU8();
    return b0 | (b1 << 8);
  };
  const readU32 = (): number => {
    const lo = readU16();
    const hi = readU16();
    return (lo | (hi << 16)) >>> 0;
  };

  readU32(); // cstTotal
  const cstUnique = readU32();
  const strings: string[] = [];

  for (let s = 0; s < cstUnique && chunkIdx < chunks.length; s++) {
    const cch = readU16();
    const flags = readU8();
    const hasRich = (flags & 0x08) !== 0;
    const hasExt = (flags & 0x04) !== 0;
    const richRuns = hasRich ? readU16() : 0;
    const extSize = hasExt ? readU32() : 0;

    let isUtf16 = (flags & 0x01) !== 0;
    let remaining = cch;
    let text = "";

    while (remaining > 0 && chunkIdx < chunks.length) {
      if (pos >= chunks[chunkIdx].length) {
        chunkIdx++;
        if (chunkIdx >= chunks.length) break;
        const contFlags = chunks[chunkIdx].readUInt8(0);
        pos = 1;
        isUtf16 = (contFlags & 0x01) !== 0;
      }
      const availBytes = chunks[chunkIdx].length - pos;
      const charSize = isUtf16 ? 2 : 1;
      const takeChars = Math.min(remaining, Math.floor(availBytes / charSize));
      if (takeChars <= 0) break;
      const slice = chunks[chunkIdx].subarray(pos, pos + takeChars * charSize);
      text += isUtf16 ? slice.toString("utf16le") : slice.toString("latin1");
      pos += takeChars * charSize;
      remaining -= takeChars;
    }

    // Skip rich text runs (4 bytes each) & extended phonetic data
    let skipBytes = richRuns * 4 + extSize;
    while (skipBytes > 0 && chunkIdx < chunks.length) {
      if (pos >= chunks[chunkIdx].length) {
        chunkIdx++;
        pos = 0;
        continue;
      }
      const avail = chunks[chunkIdx].length - pos;
      const take = Math.min(skipBytes, avail);
      pos += take;
      skipBytes -= take;
    }

    strings.push(text);
  }

  return strings;
}

export function parseXlsFile(filePath: string): ParsedSheet[] {
  const raw = fs.readFileSync(filePath);
  const stream = readOle2WorkbookStream(raw);
  const records = readBiffRecords(stream);

  let sst: string[] = [];
  const sheetsMeta: { name: string; bofOffset: number }[] = [];

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.id === 0x00fc) {
      sst = parseSst(records, i);
    } else if (r.id === 0x0085 && r.data.length >= 8) {
      const bofOffset = r.data.readUInt32LE(0);
      const len = r.data.readUInt8(6);
      const flags = r.data.readUInt8(7);
      const isUtf16 = (flags & 0x01) !== 0;
      const name = isUtf16
        ? r.data.subarray(8, 8 + len * 2).toString("utf16le")
        : r.data.subarray(8, 8 + len).toString("latin1");
      sheetsMeta.push({ name, bofOffset });
    }
  }

  const parsedSheets: ParsedSheet[] = [];

  for (const meta of sheetsMeta) {
    const startIdx = records.findIndex((r) => r.offset >= meta.bofOffset);
    if (startIdx < 0) continue;

    const cells = new Map<string, CellValue>();
    let maxRow = -1;
    let maxCol = -1;

    const setCell = (row: number, col: number, val: CellValue) => {
      if (row > maxRow) maxRow = row;
      if (col > maxCol) maxCol = col;
      cells.set(`${row}:${col}`, val);
    };

    let depth = 0;
    for (let i = startIdx; i < records.length; i++) {
      const r = records[i];
      if (r.id === 0x0809) {
        depth++;
        continue;
      }
      if (r.id === 0x000a) {
        depth--;
        if (depth <= 0) break;
        continue;
      }

      if (r.id === 0x00fd && r.data.length >= 10) {
        // LABELSST
        const row = r.data.readUInt16LE(0);
        const col = r.data.readUInt16LE(2);
        const idx = r.data.readUInt32LE(6);
        setCell(row, col, sst[idx] ?? "");
      } else if (r.id === 0x0204 && r.data.length >= 8) {
        // LABEL
        const row = r.data.readUInt16LE(0);
        const col = r.data.readUInt16LE(2);
        const cch = r.data.readUInt16LE(6);
        setCell(row, col, r.data.subarray(8, 8 + cch).toString("latin1"));
      } else if (r.id === 0x0203 && r.data.length >= 14) {
        // NUMBER
        const row = r.data.readUInt16LE(0);
        const col = r.data.readUInt16LE(2);
        setCell(row, col, r.data.readDoubleLE(6));
      } else if (r.id === 0x027e && r.data.length >= 10) {
        // RK
        const row = r.data.readUInt16LE(0);
        const col = r.data.readUInt16LE(2);
        setCell(row, col, decodeRk(r.data.readInt32LE(6)));
      } else if (r.id === 0x00bd && r.data.length >= 10) {
        // MULRK
        const row = r.data.readUInt16LE(0);
        const colFirst = r.data.readUInt16LE(2);
        const colLast = r.data.readUInt16LE(r.data.length - 2);
        for (let c = colFirst; c <= colLast; c++) {
          const off = 4 + (c - colFirst) * 6;
          if (off + 6 <= r.data.length - 2) {
            setCell(row, c, decodeRk(r.data.readInt32LE(off + 2)));
          }
        }
      } else if (r.id === 0x0006 && r.data.length >= 20) {
        // FORMULA (cached result)
        const row = r.data.readUInt16LE(0);
        const col = r.data.readUInt16LE(2);
        const flag = r.data.readUInt16LE(12);
        if (flag !== 0xffff) {
          setCell(row, col, r.data.readDoubleLE(6));
        } else {
          const type = r.data.readUInt8(6);
          if (type === 1) {
            setCell(row, col, r.data.readUInt8(8) === 1);
          } else if (type === 0 && i + 1 < records.length && records[i + 1].id === 0x0207) {
            // STRING record following FORMULA
            const sRec = records[i + 1].data;
            if (sRec.length >= 3) {
              const cch = sRec.readUInt16LE(0);
              const sFlags = sRec.readUInt8(2);
              const isUtf16 = (sFlags & 0x01) !== 0;
              setCell(
                row,
                col,
                isUtf16
                  ? sRec.subarray(3, 3 + cch * 2).toString("utf16le")
                  : sRec.subarray(3, 3 + cch).toString("latin1")
              );
            }
          }
        }
      }
    }

    const rows: CellValue[][] = [];
    for (let r = 0; r <= maxRow; r++) {
      const rowArr: CellValue[] = [];
      for (let c = 0; c <= maxCol; c++) {
        rowArr.push(cells.get(`${r}:${c}`) ?? null);
      }
      rows.push(rowArr);
    }

    parsedSheets.push({ name: meta.name, rows });
  }

  return parsedSheets;
}
