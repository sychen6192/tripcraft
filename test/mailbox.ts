// 假的寄信主機：收下寄來的信，看得到最後一封裡的連結和數字。給測試用
import { createServer, type AddressInfo } from 'node:net';

export interface Mail { to: string; subject: string; text: string; html: string; link: string; token: string; code: string }
const qp = (s: string) => Buffer.from(s.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
const word = (s: string) => s.replace(/\r\n\s+/g, ' ').replace(/\?=\s+=\?/g, '?==?').replace(/=\?utf-8\?([bq])\?([^?]*)\?=/gi, (_, k, x) => (/b/i.test(k) ? Buffer.from(x, 'base64').toString('utf8') : qp(x.replace(/_/g, ' '))));
function read(to: string, raw: string): Mail {
  const part = (type: string) => { const m = new RegExp(`Content-Type: text/${type}[\\s\\S]*?\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`, 'i').exec(raw); return !m ? '' : /encoding: base64/i.test(m[0].split('\r\n\r\n')[0]) ? Buffer.from(m[1], 'base64').toString('utf8') : qp(m[1]); };
  const text = part('plain'), link = /https?:\/\/\S+/.exec(text)?.[0] ?? '';
  return { to, subject: word(/^Subject: ([\s\S]*?)\r\n(?!\s)/m.exec(raw)?.[1] ?? ''), text, html: part('html'), link, token: link.split('#in=')[1] ?? '', code: /輸入 (\d{6})/.exec(text)?.[1] ?? '' };
}
export async function mailbox(port = 0) {
  const all: Mail[] = [], o = { /** 密碼不對，信寄不出去 */ locked: false, /** 沒有這個收件人 */ nobody: false, /** 收件人那一步回這個 */ say: '' };
  const srv = createServer(s => {
    let buf = '', data = false, to = ''; const say = (x: string) => s.write(x + '\r\n'); say('220 test ESMTP'); s.on('error', () => {});
    s.on('data', d => {
      buf += d.toString('latin1');
      for (;;) {
        const i = buf.indexOf(data ? '\r\n.\r\n' : '\r\n'); if (i < 0) return; const x = buf.slice(0, i); buf = buf.slice(i + (data ? 5 : 2));
        if (data) { all.push(read(to, x + '\r\n--')); data = false; say('250 ok'); }
        else if (/^(EHLO|HELO)/i.test(x)) say('250-test\r\n250 AUTH PLAIN LOGIN');
        else if (/^AUTH/i.test(x)) say(o.locked ? '535 5.7.8 Username and Password not accepted' : '235 ok');
        else if (/^RCPT/i.test(x)) { to = /<(.+?)>/.exec(x)![1]; say(o.say || o.nobody ? o.say || '550 5.1.1 The email account that you tried to reach does not exist' : '250 ok'); }
        else if (/^DATA/i.test(x)) { data = true; say('354 go'); }
        else if (/^QUIT/i.test(x)) { say('221 bye'); s.end(); } else say('250 ok');
      }
    });
  });
  await new Promise<void>(ok => srv.listen(port, '127.0.0.1', ok));
  return Object.assign(o, { all, port: (srv.address() as AddressInfo).port, last: (to: string) => all.findLast(m => m.to === to), close: () => { srv.close(); } });
}
export type Mailbox = Awaited<ReturnType<typeof mailbox>>;
