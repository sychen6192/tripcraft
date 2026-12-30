// 引擎用 Node 的 crypto 幫行事曆的事件編號，瀏覽器沒有同步的 SHA-1，這裡補上。
// 算出來要跟 Node 一樣：同一趟行程從哪裡匯出，行事曆都認得是同一批事件，不會變成兩份。
export function sha1(text: string): string {
  const bytes = new TextEncoder().encode(text), n = bytes.length, m = new Int32Array((((n + 8) >> 6) + 1) * 16), w = new Int32Array(80);
  for (let i = 0; i < n; i++) m[i >> 2] |= bytes[i] << (24 - (i & 3) * 8);
  m[n >> 2] |= 0x80 << (24 - (n & 3) * 8); m[m.length - 1] = n * 8;
  // 整份行程每次復原都要算，所以迴圈裡不建陣列，快六倍
  let p = 0x67452301, q = 0xefcdab89 | 0, r = 0x98badcfe | 0, s = 0x10325476, u = 0xc3d2e1f0 | 0;
  for (let at = 0; at < m.length; at += 16) {
    let a = p, b = q, c = r, d = s, e = u;
    for (let i = 0; i < 80; i++) {
      let x = i < 16 ? m[at + i] : w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; if (i > 15) x = (x << 1) | (x >>> 31); w[i] = x;
      const f = i < 20 ? ((b & c) | (~b & d)) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
      const t = (((a << 5) | (a >>> 27)) + f + e + x) | 0; e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
    }
    p = (p + a) | 0; q = (q + b) | 0; r = (r + c) | 0; s = (s + d) | 0; u = (u + e) | 0;
  }
  return [p, q, r, s, u].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
/** 引擎用到的那一小塊 node:crypto */
export const createHash = () => { let s = ''; const o = { update: (x: string) => { s += x; return o; }, digest: () => sha1(s) }; return o; };
