// 引擎用 Node 的 crypto 幫行事曆的事件編號，瀏覽器沒有同步的 SHA-1，這裡補上。
// 算出來要跟 Node 一樣：同一趟行程從哪裡匯出，行事曆都認得是同一批事件，不會變成兩份。
export function sha1(text: string): string {
  const bytes = new TextEncoder().encode(text), n = bytes.length, rol = (x: number, s: number) => (x << s) | (x >>> (32 - s));
  const m = new Uint32Array((((n + 8) >> 6) + 1) * 16), w = new Uint32Array(80);
  bytes.forEach((b, i) => { m[i >> 2] |= b << (24 - (i % 4) * 8); });
  m[n >> 2] |= 0x80 << (24 - (n % 4) * 8); m[m.length - 1] = n * 8;
  let h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let at = 0; at < m.length; at += 16) {
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      w[i] = i < 16 ? m[at + i] : rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
      const t = (rol(a, 5) + f + e + k + w[i]) | 0; e = d; d = c; c = rol(b, 30); b = a; a = t;
    }
    h = [a, b, c, d, e].map((x, i) => (x + h[i]) | 0);
  }
  return h.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
/** 引擎用到的那一小塊 node:crypto */
export const createHash = () => { let s = ''; const o = { update: (x: string) => { s += x; return o; }, digest: () => sha1(s) }; return o; };
