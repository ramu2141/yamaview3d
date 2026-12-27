/**
 * 標準 PKZIP (Deflate / Store) アーカイブの生成・展開ユーティリティ。
 * Web 標準の CompressionStream / DecompressionStream ('deflate-raw') を利用し、
 * 外部ライブラリに依存せず OS 標準の unzip / エクスプローラー互換の .zip を扱う。
 */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

async function collectStreamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function deflateRaw(input: Uint8Array): Promise<{ method: 0 | 8; data: Uint8Array }> {
  if (input.byteLength === 0 || typeof CompressionStream === 'undefined') {
    return { method: 0, data: input };
  }
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const writePromise = writer
      .write(input as unknown as BufferSource)
      .then(() => writer.close());
    const [compressed] = await Promise.all([
      collectStreamBytes(cs.readable as ReadableStream<Uint8Array>),
      writePromise,
    ]);
    if (compressed.byteLength < input.byteLength) {
      return { method: 8, data: compressed };
    }
    return { method: 0, data: input };
  } catch {
    return { method: 0, data: input };
  }
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('この環境は Deflate 圧縮の展開に対応していません。');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const writePromise = writer
    .write(compressed as unknown as BufferSource)
    .then(() => writer.close());
  const [decompressed] = await Promise.all([
    collectStreamBytes(ds.readable as ReadableStream<Uint8Array>),
    writePromise,
  ]);
  return decompressed;
}

export interface ZipInputEntry {
  /** ZIP内の相対パス（例: "settings.json", "routes/001.csv"） */
  path: string;
  content: string | Uint8Array;
}

/**
 * 複数エントリを1つの標準 .zip バイナリ (Uint8Array) に圧縮格納する。
 */
export async function createZipArchive(
  entries: ZipInputEntry[],
  now: Date = new Date()
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = toDosDateTime(now);

  interface PreparedEntry {
    nameBytes: Uint8Array;
    method: 0 | 8;
    crc32: number;
    uncompressedSize: number;
    compressedData: Uint8Array;
    localHeaderOffset: number;
  }

  const prepared: PreparedEntry[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanPath = entry.path.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBytes = encoder.encode(cleanPath);
    const rawBytes =
      typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
    const crc = computeCrc32(rawBytes);
    const { method, data: compressedData } = await deflateRaw(rawBytes);

    prepared.push({
      nameBytes,
      method,
      crc32: crc,
      uncompressedSize: rawBytes.byteLength,
      compressedData,
      localHeaderOffset: offset,
    });

    offset += 30 + nameBytes.byteLength + compressedData.byteLength;
  }

  const centralDirOffset = offset;
  let centralDirSize = 0;
  for (const p of prepared) {
    centralDirSize += 46 + p.nameBytes.byteLength;
  }

  const totalSize = centralDirOffset + centralDirSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // 1. Local File Headers + File Data
  let pos = 0;
  for (const p of prepared) {
    view.setUint32(pos, 0x04034b50, true); // Local file header signature
    view.setUint16(pos + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(pos + 6, 0x0800, true); // Bit 11: UTF-8 filename
    view.setUint16(pos + 8, p.method, true);
    view.setUint16(pos + 10, dosTime, true);
    view.setUint16(pos + 12, dosDate, true);
    view.setUint32(pos + 14, p.crc32, true);
    view.setUint32(pos + 18, p.compressedData.byteLength, true);
    view.setUint32(pos + 22, p.uncompressedSize, true);
    view.setUint16(pos + 26, p.nameBytes.byteLength, true);
    view.setUint16(pos + 28, 0, true); // Extra field length
    pos += 30;

    out.set(p.nameBytes, pos);
    pos += p.nameBytes.byteLength;

    out.set(p.compressedData, pos);
    pos += p.compressedData.byteLength;
  }

  // 2. Central Directory Headers
  for (const p of prepared) {
    view.setUint32(pos, 0x02014b50, true); // Central directory file header signature
    view.setUint16(pos + 4, 20, true); // Version made by
    view.setUint16(pos + 6, 20, true); // Version needed
    view.setUint16(pos + 8, 0x0800, true); // Bit 11: UTF-8
    view.setUint16(pos + 10, p.method, true);
    view.setUint16(pos + 12, dosTime, true);
    view.setUint16(pos + 14, dosDate, true);
    view.setUint32(pos + 16, p.crc32, true);
    view.setUint32(pos + 20, p.compressedData.byteLength, true);
    view.setUint32(pos + 24, p.uncompressedSize, true);
    view.setUint16(pos + 28, p.nameBytes.byteLength, true);
    view.setUint16(pos + 30, 0, true); // Extra length
    view.setUint16(pos + 32, 0, true); // Comment length
    view.setUint16(pos + 34, 0, true); // Disk number start
    view.setUint16(pos + 36, 0, true); // Internal attributes
    view.setUint32(pos + 38, 0, true); // External attributes
    view.setUint32(pos + 42, p.localHeaderOffset, true);
    pos += 46;

    out.set(p.nameBytes, pos);
    pos += p.nameBytes.byteLength;
  }

  // 3. End of Central Directory Record (EOCD)
  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, prepared.length, true);
  view.setUint16(pos + 10, prepared.length, true);
  view.setUint32(pos + 12, centralDirSize, true);
  view.setUint32(pos + 16, centralDirOffset, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}

/**
 * .zip バイナリを展開し、ファイルパス -> UTF-8テキスト の Map として返す。
 */
export async function extractZipTextEntries(zipBytes: Uint8Array): Promise<Map<string, string>> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  if (zipBytes.byteLength < 22) {
    throw new Error('ZIPファイルのサイズが不正です。');
  }

  // 末尾から End of Central Directory (0x06054b50) を探索する
  let eocdOffset = -1;
  const minSearch = Math.max(0, zipBytes.byteLength - 65557);
  for (let i = zipBytes.byteLength - 22; i >= minSearch; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('有効なZIPアーカイブではありません。');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const result = new Map<string, string>();

  let cdPos = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cdPos + 46 > zipBytes.byteLength || view.getUint32(cdPos, true) !== 0x02014b50) {
      throw new Error('ZIPセントラルディレクトリの構造が破損しています。');
    }

    const method = view.getUint16(cdPos + 10, true);
    const expectedCrc = view.getUint32(cdPos + 16, true);
    const compressedSize = view.getUint32(cdPos + 20, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localHeaderOffset = view.getUint32(cdPos + 42, true);

    const fileName = decoder.decode(zipBytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    cdPos += 46 + nameLen + extraLen + commentLen;

    // ディレクトリエントリはスキップ
    if (fileName.endsWith('/')) continue;

    if (
      localHeaderOffset + 30 > zipBytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      throw new Error(`ZIPローカルヘッダが不正です: ${fileName}`);
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBytes.byteLength) {
      throw new Error(`ZIPエントリのデータ範囲が不正です: ${fileName}`);
    }

    const compressedSlice = zipBytes.subarray(dataStart, dataEnd);
    let rawBytes: Uint8Array;
    if (method === 0) {
      rawBytes = compressedSlice;
    } else if (method === 8) {
      rawBytes = await inflateRaw(compressedSlice);
    } else {
      throw new Error(`未対応のZIP圧縮方式 (method=${method}): ${fileName}`);
    }

    const actualCrc = computeCrc32(rawBytes);
    if (actualCrc !== expectedCrc) {
      throw new Error(`ZIPエントリのCRCチェックサムが一致しません: ${fileName}`);
    }

    result.set(fileName, decoder.decode(rawBytes));
  }

  return result;
}
