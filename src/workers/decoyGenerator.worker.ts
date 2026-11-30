// Web Worker: generates batches of unique valid PNG micro-images with unique tEXt metadata & entropy bytes

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ -1) >>> 0;
}

function buildChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crcInput = out.subarray(4, 8 + data.length);
  dv.setUint32(8 + data.length, crc32(crcInput), false);
  return out;
}

// Valid 8x8 RGB PNG signature + IHDR + IDAT + IEND template
const PNG_PREFIX = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10,
  0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 8, 0, 0, 0, 8, 8, 2, 0, 0, 0, 75, 109, 41, 220,
  0, 0, 0, 22, 73, 68, 65, 84, 120, 156, 99, 100, 96, 248, 207, 192, 192, 192, 196, 128, 36, 48, 130, 0, 0, 122, 24, 1, 209, 250, 194, 49, 232,
]);
const PNG_IEND = new Uint8Array([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);

const encoder = new TextEncoder();

self.onmessage = (event: MessageEvent<{ startIndex: number; count: number; seedBytes?: Uint8Array }>) => {
  const { startIndex, count, seedBytes } = event.data;
  const buffers: ArrayBuffer[] = [];
  const entropy = new Uint8Array(512);

  for (let i = 0; i < count; i++) {
    const idx = startIndex + i;
    crypto.getRandomValues(entropy);
    // Mix optional fetched online base sticker bytes + unique random metadata so every file is distinct
    let hexEntropy = '';
    for (let j = 0; j < 48; j++) {
      hexEntropy += entropy[j].toString(16).padStart(2, '0');
    }
    const seedTag = seedBytes && seedBytes.length > 0 ? seedBytes[idx % seedBytes.length] : 0;
    const textPayload = encoder.encode(`FlashMaster\0decoy-${idx}-${seedTag}-${hexEntropy}`);
    const textChunk = buildChunk('tEXt', textPayload);

    // Also include a zTXt/private safe auxiliary chunk carrying 512 bytes of unique entropy
    const privPayload = new Uint8Array(16 + entropy.length);
    privPayload.set(encoder.encode(`FM${String(idx).padStart(14, '0')}`), 0);
    privPayload.set(entropy, 16);
    const privChunk = buildChunk('fmDt', privPayload);

    const fileBuf = new Uint8Array(PNG_PREFIX.length + textChunk.length + privChunk.length + PNG_IEND.length);
    let offset = 0;
    fileBuf.set(PNG_PREFIX, offset); offset += PNG_PREFIX.length;
    fileBuf.set(textChunk, offset); offset += textChunk.length;
    fileBuf.set(privChunk, offset); offset += privChunk.length;
    fileBuf.set(PNG_IEND, offset);

    buffers.push(fileBuf.buffer);
  }

  (self as unknown as { postMessage: (msg: unknown, transfer: Transferable[]) => void }).postMessage(
    { startIndex, buffers },
    buffers
  );
};
