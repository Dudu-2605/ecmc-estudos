const zlib = require("zlib");

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const denom = bax * bax + bay * bay || 1e-6;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / denom));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdHexPointy(px, py, r) {
  const kx = -0.866025404, ky = 0.5, kz = 0.577350269;
  let x = Math.abs(py), y = Math.abs(px);
  const dot = 2.0 * Math.min(kx * x + ky * y, 0.0);
  x -= dot * kx;
  y -= dot * ky;
  x -= Math.max(-kz * r, Math.min(kz * r, x));
  y -= r;
  return Math.hypot(x, y) * Math.sign(y);
}

function blend(bg, fg, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  bg[0] = Math.round(bg[0] * (1 - a) + fg[0] * a);
  bg[1] = Math.round(bg[1] * (1 - a) + fg[1] * a);
  bg[2] = Math.round(bg[2] * (1 - a) + fg[2] * a);
}

function smooth(d, aa) {
  return Math.max(0, Math.min(1, 0.5 - d / aa));
}

module.exports = function handler(req, res) {
  const rawSize = parseInt(req.query.size, 10);
  const size = rawSize === 192 ? 192 : 512;
  const aa = 2.5 / size;
  const rowBytes = 1 + size * 4;
  const raw = Buffer.alloc(size * rowBytes);

  for (let y = 0; y < size; y++) {
    const rowStart = y * rowBytes;
    raw[rowStart] = 0;
    const py = ((y + 0.5) / size) * 2 - 1;

    for (let x = 0; x < size; x++) {
      const px = ((x + 0.5) / size) * 2 - 1;
      const idx = rowStart + 1 + x * 4;
      const col = [8, 13, 26];

      const dHex = sdHexPointy(px, py, 0.68);
      blend(col, [15, 23, 42], smooth(dHex, aa));

      const t = Math.max(0, Math.min(1, (px + py + 1.4) / 2.8));
      const borderCol = t < 0.5
        ? [
            Math.round(245 + (56 - 245) * (t * 2)),
            Math.round(158 + (189 - 158) * (t * 2)),
            Math.round(11 + (248 - 11) * (t * 2))
          ]
        : [
            Math.round(56 + (168 - 56) * ((t - 0.5) * 2)),
            Math.round(189 + (85 - 189) * ((t - 0.5) * 2)),
            Math.round(248 + (247 - 248) * ((t - 0.5) * 2))
          ];
      blend(col, borderCol, smooth(Math.abs(dHex) - 0.042, aa));

      const dTri1 = sdSegment(px, py, -0.44, 0.28, 0, -0.46) - 0.036;
      const dTri2 = sdSegment(px, py, 0, -0.46, 0.44, 0.28) - 0.036;
      const dBar = sdSegment(px, py, -0.29, 0.04, 0.29, 0.04) - 0.030;
      blend(col, [245, 158, 11], smooth(Math.min(dTri1, dTri2, dBar), aa));

      const gx = px, gy = py - 0.04;
      blend(col, [15, 23, 42], smooth(Math.hypot(gx, gy) - 0.17, aa));
      blend(col, [56, 189, 248], smooth(Math.abs(Math.hypot(gx, gy) - 0.17) - 0.034, aa));
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4;
        const dx = Math.cos(ang), dy = Math.sin(ang);
        const dTooth = sdSegment(gx, gy, dx * 0.18, dy * 0.18, dx * 0.25, dy * 0.25) - 0.028;
        blend(col, [56, 189, 248], smooth(dTooth, aa));
      }

      blend(col, [168, 85, 247], smooth(sdSegment(px, py, -0.32, 0.44, 0.32, 0.44) - 0.026, aa));
      const dNodeL = Math.hypot(px + 0.44, py - 0.28) - 0.068;
      const dNodeR = Math.hypot(px - 0.44, py - 0.28) - 0.068;
      const dNodeT = Math.hypot(px, py + 0.46) - 0.068;
      blend(col, [168, 85, 247], smooth(Math.min(dNodeL, dNodeR), aa));
      blend(col, [56, 189, 248], smooth(dNodeT, aa));

      raw[idx] = col[0];
      raw[idx + 1] = col[1];
      raw[idx + 2] = col[2];
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const png = Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0))
  ]);

  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=86400");
  return res.status(200).send(png);
};
