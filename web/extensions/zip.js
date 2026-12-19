/**
 * ADR-0125 M2: minimal, defensive ZIP reader for plugin packages (.isekai-plugin / .zip).
 *
 * Classic script + IIFE. Supports stored (0) and deflate (8) entries, validates the
 * central directory, local headers, path safety, sizes, compression ratio, CRC32 and
 * rejects encryption, multi-disk archives, symlinks and ZIP64. Extraction is async
 * because deflate uses the browser/Node standard DecompressionStream('deflate-raw').
 */
(() => {
  const Contract = (typeof window !== 'undefined' && window.IsekaiExtensionContract) || null;
  const LIMITS = (Contract && Contract.limits && Contract.limits.package) || {
    maxPackageBytes: 8388608,
    maxTotalBytes: 16777216,
    maxFileBytes: 4194304,
    maxFiles: 256,
    maxCompressionRatio: 100,
    maxPathLength: 200,
  };

  function zipError(code, message, details) {
    const err = new Error(message || code);
    err.code = code || 'PLUGIN_PACKAGE_INVALID';
    if (details && typeof details === 'object') err.details = details;
    return err;
  }

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function viewOf(bytes) {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  function u16(dv, off) { return dv.getUint16(off, true); }
  function u32(dv, off) { return dv.getUint32(off, true); }

  function findEocd(bytes, dv) {
    const min = Math.max(0, bytes.length - 22 - 65535);
    for (let i = bytes.length - 22; i >= min; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
        const commentLen = u16(dv, i + 20);
        if (i + 22 + commentLen === bytes.length) return i;
      }
    }
    return -1;
  }

  function decodeName(bytes) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      throw zipError('PLUGIN_PACKAGE_INVALID', 'ZIP entry name is not valid UTF-8');
    }
  }

  async function inflateRaw(data) {
    if (typeof DecompressionStream !== 'function') {
      throw zipError('PLUGIN_PACKAGE_INVALID', 'DecompressionStream is unavailable');
    }
    try {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const ab = await new Response(stream).arrayBuffer();
      return new Uint8Array(ab);
    } catch (e) {
      throw zipError('PLUGIN_PACKAGE_INVALID', 'ZIP deflate stream is corrupt: ' + (e && e.message ? e.message : e));
    }
  }

  function unsafeDirectoryName(name) {
    return /(^|\/)\.\.(\/|$)/.test(name) || name.startsWith('/') || name.includes('\\');
  }

  /**
   * @param {ArrayBuffer|Uint8Array} input raw ZIP bytes
   * @param {object} [options] overrides for tests ({limits})
   * @returns {Promise<{entries: Array<{path:string,data:Uint8Array,uncompressedSize:number,compressedSize:number,crc32:number,method:number}>, totalBytes:number, fileCount:number, compressedBytes:number}>}
   */
  async function unpack(input, options) {
    const opts = options || {};
    const limits = Object.assign({}, LIMITS, opts.limits || {});
    let bytes;
    if (input instanceof Uint8Array) bytes = input;
    else if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(input) && !(input instanceof DataView)) {
      bytes = new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    } else if (input instanceof ArrayBuffer || Object.prototype.toString.call(input) === '[object ArrayBuffer]') bytes = new Uint8Array(input);
    else if (input && input.buffer && (input.buffer instanceof ArrayBuffer || Object.prototype.toString.call(input.buffer) === '[object ArrayBuffer]')) bytes = new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    else throw zipError('PLUGIN_PACKAGE_INVALID', 'ZIP input must be bytes');

    if (!bytes.length || bytes.length < 22) throw zipError('PLUGIN_PACKAGE_INVALID', 'file is too small to be a ZIP package');
    if (bytes.length > limits.maxPackageBytes) {
      throw zipError('PLUGIN_PACKAGE_TOO_LARGE', `package is ${bytes.length} bytes; limit is ${limits.maxPackageBytes}`);
    }
    const dv = viewOf(bytes);
    if (bytes.length >= 4 && u32(dv, 0) === 0x08074b50) {
      // Self-extracting/prefixed archives are not valid plugin packages.
      throw zipError('PLUGIN_PACKAGE_INVALID', 'ZIP data descriptor at offset 0 (unsupported archive layout)');
    }
    const eocd = findEocd(bytes, dv);
    if (eocd < 0) throw zipError('PLUGIN_PACKAGE_INVALID', 'ZIP end-of-central-directory record not found');
    const diskNo = u16(dv, eocd + 4);
    const cdDisk = u16(dv, eocd + 6);
    const countDisk = u16(dv, eocd + 8);
    const count = u16(dv, eocd + 10);
    const cdSize = u32(dv, eocd + 12);
    const cdOffset = u32(dv, eocd + 16);
    if (diskNo !== 0 || cdDisk !== 0 || countDisk !== count) {
      throw zipError('PLUGIN_PACKAGE_INVALID', 'multi-disk ZIP archives are not supported');
    }
    if (count === 0xFFFF || cdOffset === 0xFFFFFFFF || cdSize === 0xFFFFFFFF) {
      throw zipError('PLUGIN_PACKAGE_INVALID', 'ZIP64 archives are not supported');
    }
    if (count > limits.maxFiles) {
      throw zipError('PLUGIN_PACKAGE_TOO_MANY_FILES', `ZIP has ${count} entries; limit is ${limits.maxFiles}`);
    }
    if (cdOffset + cdSize > eocd || cdSize > bytes.length) {
      throw zipError('PLUGIN_PACKAGE_INVALID', 'ZIP central directory is out of bounds');
    }

    const entries = [];
    const seen = new Set();
    let cursor = cdOffset;
    let totalBytes = 0;
    for (let i = 0; i < count; i++) {
      if (cursor + 46 > bytes.length || u32(dv, cursor) !== 0x02014b50) {
        throw zipError('PLUGIN_PACKAGE_INVALID', 'invalid ZIP central directory entry');
      }
      const flags = u16(dv, cursor + 8);
      const method = u16(dv, cursor + 10);
      const crc = u32(dv, cursor + 16);
      const compSize = u32(dv, cursor + 20);
      const uncompSize = u32(dv, cursor + 24);
      const nameLen = u16(dv, cursor + 28);
      const extraLen = u16(dv, cursor + 30);
      const commentLen = u16(dv, cursor + 32);
      const diskStart = u16(dv, cursor + 34);
      const externalAttrs = u32(dv, cursor + 38);
      const localOffset = u32(dv, cursor + 42);
      if (cursor + 46 + nameLen + extraLen + commentLen > bytes.length) {
        throw zipError('PLUGIN_PACKAGE_INVALID', 'truncated ZIP central directory entry');
      }
      if (flags & 0x0001 || flags & 0x0040) throw zipError('PLUGIN_PACKAGE_INVALID', 'encrypted ZIP entries are not allowed');
      if (diskStart !== 0) throw zipError('PLUGIN_PACKAGE_INVALID', 'multi-disk ZIP entries are not supported');
      if (method !== 0 && method !== 8) throw zipError('PLUGIN_PACKAGE_INVALID', `unsupported ZIP compression method ${method}`);
      const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLen);
      const name = decodeName(nameBytes);
      cursor += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith('/')) {
        // Directory entries are ignored only when safe and empty.
        if (!unsafeDirectoryName(name) || uncompSize !== 0) {
          if (unsafeDirectoryName(name)) throw zipError('PLUGIN_PACKAGE_PATH_INVALID', `unsafe directory entry: ${name}`);
          throw zipError('PLUGIN_PACKAGE_INVALID', `directory entry with content: ${name}`);
        }
        continue;
      }
      if (name.length === 0 || name.length > limits.maxPathLength ||
          unsafeDirectoryName(name) ||
          (Contract && typeof Contract.isPackagePath === 'function' && !Contract.isPackagePath(name))) {
        throw zipError('PLUGIN_PACKAGE_PATH_INVALID', `unsafe or invalid package path: ${name}`);
      }
      if (((externalAttrs >>> 16) & 0xF000) === 0xA000) {
        throw zipError('PLUGIN_PACKAGE_PATH_INVALID', `symlink entry is not allowed: ${name}`);
      }
      if (seen.has(name)) throw zipError('PLUGIN_PACKAGE_DUPLICATE_ENTRY', `duplicate ZIP entry: ${name}`);
      seen.add(name);
      if (uncompSize > limits.maxFileBytes) {
        throw zipError('PLUGIN_PACKAGE_TOO_LARGE', `entry ${name} is ${uncompSize} bytes; limit is ${limits.maxFileBytes}`);
      }
      totalBytes += uncompSize;
      if (totalBytes > limits.maxTotalBytes) {
        throw zipError('PLUGIN_PACKAGE_TOO_LARGE', `uncompressed total exceeds ${limits.maxTotalBytes} bytes`);
      }
      if (uncompSize > 4096 && compSize > 0 && uncompSize > compSize * limits.maxCompressionRatio) {
        throw zipError('PLUGIN_PACKAGE_RATIO_EXCEEDED', `entry ${name} compression ratio exceeds ${limits.maxCompressionRatio}:1`);
      }
      if (uncompSize > 0 && compSize === 0) {
        throw zipError('PLUGIN_PACKAGE_RATIO_EXCEEDED', `entry ${name} has zero compressed bytes for non-empty data`);
      }

      if (localOffset + 30 > bytes.length || u32(dv, localOffset) !== 0x04034b50) {
        throw zipError('PLUGIN_PACKAGE_INVALID', `invalid local header for ${name}`);
      }
      const lFlags = u16(dv, localOffset + 6);
      const lMethod = u16(dv, localOffset + 8);
      const lNameLen = u16(dv, localOffset + 26);
      const lExtraLen = u16(dv, localOffset + 28);
      if (lFlags & 0x0001 || lFlags & 0x0040 || lMethod !== method) {
        throw zipError('PLUGIN_PACKAGE_INVALID', `local header mismatch for ${name}`);
      }
      if (localOffset + 30 + lNameLen + lExtraLen > bytes.length) {
        throw zipError('PLUGIN_PACKAGE_INVALID', `truncated local header for ${name}`);
      }
      const localName = decodeName(bytes.subarray(localOffset + 30, localOffset + 30 + lNameLen));
      if (localName !== name) throw zipError('PLUGIN_PACKAGE_INVALID', `local/central name mismatch for ${name}`);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const dataEnd = dataStart + compSize;
      if (dataEnd > bytes.length) throw zipError('PLUGIN_PACKAGE_INVALID', `truncated data for ${name}`);
      const compressed = bytes.subarray(dataStart, dataEnd);
      let data;
      if (method === 0) {
        data = compressed.slice();
        if (data.length !== uncompSize) throw zipError('PLUGIN_PACKAGE_INVALID', `stored size mismatch for ${name}`);
      } else {
        data = await inflateRaw(compressed);
        if (data.length !== uncompSize) throw zipError('PLUGIN_PACKAGE_INVALID', `inflated size mismatch for ${name}`);
      }
      if (crc32(data) !== crc) throw zipError('PLUGIN_PACKAGE_INVALID', `CRC mismatch for ${name}`);
      entries.push({
        path: name, data, uncompressedSize: uncompSize, compressedSize: compSize, crc32: crc, method,
      });
    }
    if (totalBytes > Math.max(4096, bytes.length * limits.maxCompressionRatio)) {
      throw zipError('PLUGIN_PACKAGE_RATIO_EXCEEDED', `archive compression ratio exceeds ${limits.maxCompressionRatio}:1`);
    }
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return { entries, totalBytes, fileCount: entries.length, compressedBytes: bytes.length };
  }

  const api = Object.freeze({ unpack, crc32, limits: LIMITS });
  if (typeof window !== 'undefined') window.IsekaiZip = api;
  if (typeof globalThis !== 'undefined') globalThis.IsekaiZip = api;
})();
