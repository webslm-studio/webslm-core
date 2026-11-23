// Copyright 2026 The WebSLM Authors
// SPDX-License-Identifier: Apache-2.0
//
// Incremental SHA-256, for checking a model file before it is parsed.
//
// Why not crypto.subtle.digest: it takes the whole input as one buffer, and these files run to
// 1.9 GB. Holding a second copy of that in memory is exactly what the download avoids by
// streaming to storage. There is no streaming WebCrypto digest, so this hashes block by block
// as the bytes arrive and never holds more than one chunk.
//
// It is the real SHA-256 of the file, so `sha256sum model.gguf` on any machine gives the same
// value, and so does Hugging Face's own `lfs.sha256` for the file. A hash nobody else can
// reproduce is a hash nobody can check.

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export class Sha256 {
  constructor() {
    this.h = new Int32Array([
      0x6a09e667 | 0, 0xbb67ae85 | 0, 0x3c6ef372 | 0, 0xa54ff53a | 0,
      0x510e527f | 0, 0x9b05688c | 0, 0x1f83d9ab | 0, 0x5be0cd19 | 0,
    ]);
    this.w = new Int32Array(64);
    this.tail = new Uint8Array(64); // bytes left over from the last update, less than one block
    this.tailLength = 0;
    this.length = 0; // total bytes seen (exact to 2^53, far beyond any model file)
  }

  // One 64-byte block, read big-endian from `bytes` at `at`.
  #block(bytes, at) {
    const w = this.w;
    for (let i = 0; i < 16; i++, at += 4) {
      w[i] = (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
    }
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    const h = this.h;
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], x = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (x + S1 + ch + K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      x = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + x) | 0;
  }

  // bytes: Uint8Array. Any length; whatever doesn't fill a block waits for the next call.
  update(bytes) {
    this.length += bytes.length;
    let at = 0;
    if (this.tailLength) {
      const want = Math.min(64 - this.tailLength, bytes.length);
      this.tail.set(bytes.subarray(0, want), this.tailLength);
      this.tailLength += want;
      at = want;
      if (this.tailLength < 64) return this;
      this.#block(this.tail, 0);
      this.tailLength = 0;
    }
    for (const end = bytes.length - 63; at < end; at += 64) this.#block(bytes, at);
    if (at < bytes.length) {
      this.tail.set(bytes.subarray(at), 0);
      this.tailLength = bytes.length - at;
    }
    return this;
  }

  // Lowercase hex. Call once: it finishes the hash.
  hex() {
    const bits = this.length * 8;
    const pad = new Uint8Array(this.tailLength + 1 + ((55 - this.tailLength) & 63) + 8);
    pad.set(this.tail.subarray(0, this.tailLength), 0);
    pad[this.tailLength] = 0x80;
    // The length goes in the last 8 bytes, big-endian. Split so it stays exact past 2^32 bytes.
    const high = Math.floor(bits / 0x100000000);
    const low = bits >>> 0;
    const end = pad.length - 8;
    for (let i = 0; i < 4; i++) {
      pad[end + i] = (high >>> ((3 - i) * 8)) & 0xff;
      pad[end + 4 + i] = (low >>> ((3 - i) * 8)) & 0xff;
    }
    this.tailLength = 0;
    for (let at = 0; at < pad.length; at += 64) this.#block(pad, at);
    let out = '';
    for (let i = 0; i < 8; i++) out += (this.h[i] >>> 0).toString(16).padStart(8, '0');
    return out;
  }
}

// SHA-256 of a Blob, read in chunks so a 1.9 GB file never sits in memory twice.
// onProgress(fraction) is called as it goes; it reads the blob once, start to end.
export async function sha256OfBlob(blob, onProgress) {
  const hash = new Sha256();
  const reader = blob.stream().getReader();
  let done = 0;
  for (;;) {
    const { value, done: finished } = await reader.read();
    if (finished) break;
    hash.update(value);
    done += value.length;
    if (onProgress && blob.size) onProgress(done / blob.size);
  }
  return hash.hex();
}

// True only when both sides are the same SHA-256, written as 64 hex digits. Case and surrounding
// space are ignored; anything that isn't a digest -- undefined, '', a truncated or non-hex string --
// is a mismatch, so a missing or malformed hash can never compare equal to another missing one.
const HEX_SHA256 = /^[0-9a-f]{64}$/;
export const sameDigest = (a, b) => {
  const left = typeof a === 'string' ? a.trim().toLowerCase() : '';
  const right = typeof b === 'string' ? b.trim().toLowerCase() : '';
  return HEX_SHA256.test(left) && left === right;
};
