/**
 * Encodes and decodes compact shareable workspace snapshots in URL hash (`#s=...`).
 */

export interface ShareSnapshotPayload {
  v: 1;
  name: string;
  code: string;
  params: Record<string, number>;
}

const HASH_PREFIX = '#s=';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    out +=
      B64_CHARS[(triplet >> 18) & 63] +
      B64_CHARS[(triplet >> 12) & 63] +
      (i + 1 < bytes.length ? B64_CHARS[(triplet >> 6) & 63] : '=') +
      (i + 2 < bytes.length ? B64_CHARS[triplet & 63] : '=');
  }
  return out;
}

function decodeBase64(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  const clean = b64.replace(/=+$/, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_CHARS.indexOf(clean[i]);
    const c1 = B64_CHARS.indexOf(clean[i + 1]);
    const c2 = i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]) : -1;
    const c3 = i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]) : -1;
    if (c0 < 0 || c1 < 0 || (i + 2 < clean.length && c2 < 0) || (i + 3 < clean.length && c3 < 0)) {
      throw new Error('Invalid base64 character');
    }
    const triple = (c0 << 18) | (c1 << 12) | ((c2 >= 0 ? c2 : 0) << 6) | (c3 >= 0 ? c3 : 0);
    out.push((triple >> 16) & 0xff);
    if (c2 >= 0) out.push((triple >> 8) & 0xff);
    if (c3 >= 0) out.push(triple & 0xff);
  }
  return new Uint8Array(out);
}

function toBase64Url(bytes: Uint8Array): string {
  return encodeBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return decodeBase64(padded);
}

export function encodeShareSnapshot(payload: Omit<ShareSnapshotPayload, 'v'>): string {
  const obj: ShareSnapshotPayload = {
    v: 1,
    name: payload.name,
    code: payload.code,
    params: payload.params ?? {},
  };
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  return `${HASH_PREFIX}${toBase64Url(bytes)}`;
}

export function decodeShareSnapshot(hash: string): ShareSnapshotPayload | null {
  if (!hash || !hash.startsWith(HASH_PREFIX)) return null;
  const encoded = hash.slice(HASH_PREFIX.length).trim();
  if (!encoded) return null;
  try {
    const bytes = fromBase64Url(encoded);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<ShareSnapshotPayload>;
    if (
      parsed &&
      parsed.v === 1 &&
      typeof parsed.name === 'string' &&
      typeof parsed.code === 'string'
    ) {
      const cleanParams: Record<string, number> = {};
      if (parsed.params && typeof parsed.params === 'object') {
        for (const [k, v] of Object.entries(parsed.params)) {
          if (typeof v === 'number' && Number.isFinite(v)) cleanParams[k] = v;
        }
      }
      return { v: 1, name: parsed.name, code: parsed.code, params: cleanParams };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildShareUrl(
  baseHref: string,
  payload: Omit<ShareSnapshotPayload, 'v'>
): string {
  const cleanBase = baseHref.split('#')[0];
  return `${cleanBase}${encodeShareSnapshot(payload)}`;
}
