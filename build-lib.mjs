import { Script } from 'node:vm';
import { deflateRawSync } from 'node:zlib';

const CORE_MARKER = '/* __TRUSTED_BASE__ */ { sources: {}, trusted: [], disputed: [], malware: [] }';

// Git checks text out with CRLF on Windows; I ship LF everywhere so the archives match.
export const toLf = (text) => text.replace(/\r\n/g, '\n');

export function inlineBase(coreSrc, base) {
  if (coreSrc.split(CORE_MARKER).length !== 2) throw new Error('expected exactly one trusted-sites marker in src/core.js');
  // A replacement function keeps "$&" and friends in the data literal.
  return coreSrc.replace(CORE_MARKER, () => '/* inlined from src/trusted-sites.json */ ' + JSON.stringify(base));
}

export function assertParses(code, filename) {
  new Script(code, { filename });
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

// 1980-01-01 00:00, the ZIP epoch: file times must not leak into the archive.
const DOS_TIME = 0;
const DOS_DATE = 0x21;

// Takes [{ name, data }]. Firefox expects manifest.json to be the first entry in the archive.
export function buildZip(files) {
  const entries = [...files].sort((a, b) => {
    if (a.name === b.name) return 0;
    if (a.name === 'manifest.json') return -1;
    if (b.name === 'manifest.json') return 1;
    return a.name < b.name ? -1 : 1;
  });
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const file of entries) {
    const name = Buffer.from(file.name, 'utf8');
    const raw = file.data;
    const deflated = deflateRawSync(raw, { level: 9 });
    // Fall back to STORE when compression does not help.
    const useDeflate = deflated.length < raw.length;
    const data = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    chunks.push(local, name, data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(DOS_TIME, 12);
    cd.writeUInt16LE(DOS_DATE, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);

    offset += local.length + name.length + data.length;
  }

  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...chunks, cdBuf, end]);
}
