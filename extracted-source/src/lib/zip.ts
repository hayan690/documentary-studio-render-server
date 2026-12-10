import { baseOf } from './srt';

export interface UnzippedEntry {
  name: string;
  blob: Blob;
}

export async function unzipFile(
  file: File,
  onProgress?: (done: number, total: number, name: string) => boolean | void
): Promise<{ files: UnzippedEntry[]; failed: string[] }> {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 66000)).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) {
    throw new Error('This is not a readable ZIP file.');
  }

  const count = tail.getUint16(e + 10, true);
  const size = tail.getUint32(e + 12, true);
  const start = tail.getUint32(e + 16, true);
  if (count === 65535 || start === 0xffffffff) {
    throw new Error('ZIP64 archives (over 4 GB or 65,535 files) are not supported.');
  }

  const dir = new DataView(await file.slice(start, start + size).arrayBuffer());
  const out: UnzippedEntry[] = [];
  const failed: string[] = [];
  let offset = 0;
  let totalUncompressed = 0;

  for (let i = 0; i < count; i++) {
    const flags = dir.getUint16(offset + 8, true);
    const method = dir.getUint16(offset + 10, true);
    const csize = dir.getUint32(offset + 20, true);
    const usize = dir.getUint32(offset + 24, true);
    const nl = dir.getUint16(offset + 28, true);
    const xl = dir.getUint16(offset + 30, true);
    const cl = dir.getUint16(offset + 32, true);
    const local = dir.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, offset + 46, nl));
    offset += 46 + nl + xl + cl;
    if (onProgress) {
      if (onProgress(i + 1, count, name) === false) break;
      if (i % 6 === 0) await new Promise((r) => setTimeout(r, 0));
    }

    if (name.endsWith('/') || name.startsWith('__MACOSX/') || baseOf(name) === '.DS_Store') {
      continue;
    }

    totalUncompressed += usize;
    if (totalUncompressed > 1.5e9) {
      throw new Error(
        'The ZIP unpacks to more than 1.5 GB, too large for a browser. Split it into parts.'
      );
    }

    try {
      if (flags & 1) throw new Error('password protected');
      const header = new DataView(await file.slice(local, local + 30).arrayBuffer());
      const from = local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
      let data = file.slice(from, from + csize);
      if (method === 8) {
        data = await new Response(
          data.stream().pipeThrough(new DecompressionStream('deflate-raw'))
        ).blob();
      } else if (method !== 0) {
        throw new Error('unsupported compression');
      }
      if (data.size !== usize) throw new Error('damaged');
      out.push({ name, blob: data });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'could not unpack';
      failed.push(`${name}: ${msg || 'could not unpack'}`);
    }
  }

  return { files: out, failed };
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export async function makeZip(entries: Array<{ name: string; blob: Blob }>): Promise<Blob> {
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const { name, blob } of entries) {
    const nm = new TextEncoder().encode(name);
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));

    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x800, true);
    h.setUint16(12, 33, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, blob.size, true);
    h.setUint32(22, blob.size, true);
    h.setUint16(26, nm.length, true);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x800, true);
    c.setUint16(14, 33, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, blob.size, true);
    c.setUint32(24, blob.size, true);
    c.setUint16(28, nm.length, true);
    c.setUint32(42, offset, true);

    parts.push(h.buffer, nm, blob);
    central.push(new Uint8Array(c.buffer), nm);
    offset += 30 + nm.length + blob.size;
  }

  const centralSize = central.reduce((acc, chunk) => acc + chunk.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...parts, ...central.map((u) => u.buffer as ArrayBuffer), end.buffer], {
    type: 'application/zip',
  });
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
