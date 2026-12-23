/**
 * Pure-TypeScript zero-dependency GIF89a animated encoder.
 * Uses adaptive median-cut 256-color quantization with a fast RGB LUT
 * and variable-width (9–12 bit) LZW compression with NETSCAPE2.0 looping.
 */

export interface GifFrameInput {
  rgba: Uint8ClampedArray;
  delayCs?: number; // delay in centiseconds (1/100 s)
}

export interface GifEncodeOptions {
  width: number;
  height: number;
  frames: GifFrameInput[];
  defaultDelayCs?: number;
  loopCount?: number; // 0 = infinite loop
}

class ByteWriter {
  private buf: number[] = [];

  byte(v: number) {
    this.buf.push(v & 0xff);
  }

  uint16LE(v: number) {
    this.buf.push(v & 0xff, (v >> 8) & 0xff);
  }

  ascii(s: string) {
    for (let i = 0; i < s.length; i++) {
      this.buf.push(s.charCodeAt(i) & 0xff);
    }
  }

  bytes(arr: Uint8Array | number[]) {
    for (let i = 0; i < arr.length; i++) {
      this.buf.push(arr[i] & 0xff);
    }
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

interface ColorBox {
  colors: number[]; // packed 0xRRGGBB
  rMin: number;
  rMax: number;
  gMin: number;
  gMax: number;
  bMin: number;
  bMax: number;
}

function makeBox(colors: number[]): ColorBox {
  let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
  for (let i = 0; i < colors.length; i++) {
    const c = colors[i];
    const r = (c >> 16) & 0xff;
    const g = (c >> 8) & 0xff;
    const b = c & 0xff;
    if (r < rMin) rMin = r;
    if (r > rMax) rMax = r;
    if (g < gMin) gMin = g;
    if (g > gMax) gMax = g;
    if (b < bMin) bMin = b;
    if (b > bMax) bMax = b;
  }
  return { colors, rMin, rMax, gMin, gMax, bMin, bMax };
}

function buildMedianCutPalette(frames: GifFrameInput[], maxColors = 256): Uint8Array {
  // Sample pixels across all frames with stride capping total sample count
  let totalPixels = 0;
  for (const f of frames) totalPixels += f.rgba.length >> 2;
  const maxSamples = 24000;
  const stride = Math.max(1, Math.floor(totalPixels / maxSamples));

  const samples: number[] = [];
  let cursor = 0;
  for (const f of frames) {
    const rgba = f.rgba;
    const n = rgba.length >> 2;
    for (let i = 0; i < n; i++) {
      if (cursor % stride === 0) {
        const off = i << 2;
        // Slightly quantize LSB to merge imperceptibly identical pixels for richer boxes
        const r = rgba[off] & 0xf8;
        const g = rgba[off + 1] & 0xf8;
        const b = rgba[off + 2] & 0xf8;
        samples.push((r << 16) | (g << 8) | b);
      }
      cursor++;
    }
  }

  const palette = new Uint8Array(maxColors * 3);
  if (samples.length === 0) return palette;

  const boxes: ColorBox[] = [makeBox(samples)];
  while (boxes.length < maxColors) {
    let bestIdx = -1;
    let bestRange = -1;
    let bestAxis = 0;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.colors.length < 2) continue;
      const rRange = box.rMax - box.rMin;
      const gRange = box.gMax - box.gMin;
      const bRange = box.bMax - box.bMin;
      const range = Math.max(rRange, gRange, bRange);
      if (range > bestRange) {
        bestRange = range;
        bestIdx = i;
        bestAxis = rRange >= gRange && rRange >= bRange ? 16 : gRange >= bRange ? 8 : 0;
      }
    }
    if (bestIdx < 0 || bestRange === 0) break;
    const target = boxes.splice(bestIdx, 1)[0];
    const shift = bestAxis;
    target.colors.sort((a, b) => ((a >> shift) & 0xff) - ((b >> shift) & 0xff));
    const mid = target.colors.length >> 1;
    boxes.push(makeBox(target.colors.slice(0, mid)));
    boxes.push(makeBox(target.colors.slice(mid)));
  }

  const count = Math.min(maxColors, boxes.length);
  for (let i = 0; i < count; i++) {
    const cs = boxes[i].colors;
    let rSum = 0, gSum = 0, bSum = 0;
    for (let j = 0; j < cs.length; j++) {
      const c = cs[j];
      rSum += (c >> 16) & 0xff;
      gSum += (c >> 8) & 0xff;
      bSum += c & 0xff;
    }
    const n = cs.length || 1;
    palette[i * 3] = Math.round(rSum / n);
    palette[i * 3 + 1] = Math.round(gSum / n);
    palette[i * 3 + 2] = Math.round(bSum / n);
  }
  return palette;
}

function nearestColorFactory(palette: Uint8Array): (r: number, g: number, b: number) => number {
  const numColors = palette.length / 3;
  // 5-bit per channel cache is too large (32k); 4-bit (4096) is instant and tiny
  const lut = new Int16Array(4096);
  lut.fill(-1);
  return (r: number, g: number, b: number) => {
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const cached = lut[key];
    if (cached >= 0) return cached;
    const qr = (r & 0xf0) | 0x08;
    const qg = (g & 0xf0) | 0x08;
    const qb = (b & 0xf0) | 0x08;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < numColors; i++) {
      const dr = qr - palette[i * 3];
      const dg = qg - palette[i * 3 + 1];
      const db = qb - palette[i * 3 + 2];
      // Slight perceptual weighting toward green
      const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
      if (d < bestDist) {
        bestDist = d;
        best = i;
        if (d === 0) break;
      }
    }
    lut[key] = best;
    return best;
  };
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const maxCode = 4096;

  const out: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const writeBits = (code: number, width: number) => {
    bitBuf |= code << bitCount;
    bitCount += width;
    while (bitCount >= 8) {
      out.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  // Use a lighter flat hash map so reset is fast on large animations
  const dict = new Map<number, number>();
  const clearDict = () => {
    dict.clear();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  writeBits(clearCode, codeSize);
  clearDict();

  if (indices.length > 0) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const hit = dict.get(key);
      if (hit !== undefined) {
        prefix = hit;
      } else {
        writeBits(prefix, codeSize);
        if (nextCode < maxCode) {
          dict.set(key, nextCode++);
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else {
          writeBits(clearCode, codeSize);
          clearDict();
        }
        prefix = k;
      }
    }
    writeBits(prefix, codeSize);
  }

  writeBits(eoiCode, codeSize);
  if (bitCount > 0) {
    out.push(bitBuf & 0xff);
  }

  return new Uint8Array(out);
}

/**
 * Encodes RGBA frames into a looping GIF89a Uint8Array.
 */
export function encodeAnimatedGifBytes(opts: GifEncodeOptions): Uint8Array {
  const width = Math.max(1, Math.min(65535, Math.round(opts.width)));
  const height = Math.max(1, Math.min(65535, Math.round(opts.height)));
  const frames = opts.frames;
  const defaultDelay = Math.max(2, Math.round(opts.defaultDelayCs ?? 5));
  const loopCount = Math.max(0, Math.round(opts.loopCount ?? 0));

  const palette = buildMedianCutPalette(frames, 256);
  const nearest = nearestColorFactory(palette);

  const w = new ByteWriter();
  // Header
  w.ascii('GIF89a');
  // Logical Screen Descriptor (Global Color Table, 256 colors => size field = 7)
  w.uint16LE(width);
  w.uint16LE(height);
  w.byte(0xf7); // GCT flag=1, color res=7, sort=0, size=7 (256 entries)
  w.byte(0); // bg color index
  w.byte(0); // pixel aspect ratio
  // Global Color Table
  w.bytes(palette);

  // NETSCAPE2.0 looping extension when animated
  if (frames.length > 1) {
    w.byte(0x21); // Extension Introducer
    w.byte(0xff); // Application Extension
    w.byte(11);
    w.ascii('NETSCAPE2.0');
    w.byte(3);
    w.byte(1);
    w.uint16LE(loopCount);
    w.byte(0);
  }

  const pxCount = width * height;
  const indices = new Uint8Array(pxCount);

  for (let f = 0; f < frames.length; f++) {
    const frame = frames[f];
    const rgba = frame.rgba;
    const delayCs = Math.max(2, Math.round(frame.delayCs ?? defaultDelay));

    for (let i = 0; i < pxCount; i++) {
      const off = i << 2;
      indices[i] = nearest(rgba[off] ?? 0, rgba[off + 1] ?? 0, rgba[off + 2] ?? 0);
    }

    // Graphic Control Extension
    w.byte(0x21);
    w.byte(0xf9);
    w.byte(4);
    w.byte(0x04); // disposal = do not dispose
    w.uint16LE(delayCs);
    w.byte(0); // transparent index (unused)
    w.byte(0);

    // Image Descriptor
    w.byte(0x2c);
    w.uint16LE(0);
    w.uint16LE(0);
    w.uint16LE(width);
    w.uint16LE(height);
    w.byte(0); // no local color table

    // LZW Image Data
    const minCodeSize = 8;
    w.byte(minCodeSize);
    const compressed = lzwEncode(indices, minCodeSize);
    let offset = 0;
    while (offset < compressed.length) {
      const chunkLen = Math.min(255, compressed.length - offset);
      w.byte(chunkLen);
      for (let i = 0; i < chunkLen; i++) {
        w.byte(compressed[offset + i]);
      }
      offset += chunkLen;
    }
    w.byte(0); // block terminator
  }

  // Trailer
  w.byte(0x3b);
  return w.toUint8Array();
}
