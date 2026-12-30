// 寄登入信。信裡有一個連結，按了就登入；還有一組數字，給裝在 iPhone 主畫面的 app 用：它跟 Safari 的登入是分開的，連結會開到 Safari 去。
import { createTransport } from 'nodemailer';
import { config } from './config.ts';

const m = config.mail, near = !!m && /^(127\.|localhost$|::1$)/.test(m.host);
const post = m && createTransport({ host: m.host, port: m.port, secure: m.port === 465, requireTLS: m.port !== 465 && !near, auth: { user: m.user, pass: m.pass }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
export const canMail = !!post;

const TEXT = (code: string, link: string) => `${link ? `按這裡登入：\n${link}\n\n或輸入 ${code}` : `在登入畫面輸入 ${code}`}\n\n15 分鐘內有效。不是你要登入的話，不用理它。\n`;
const HTML = (code: string, link: string) => `<div style="max-width:420px;margin:0 auto;padding:32px 20px;font:16px/1.6 -apple-system,BlinkMacSystemFont,'PingFang TC','Microsoft JhengHei',sans-serif;color:#000000">
${link ? `<p style="margin:0 0 24px"><a href="${link}" style="display:inline-block;padding:12px 28px;border-radius:999px;background:#006ff5;color:#ffffff;text-decoration:none;font-weight:600">登入 TripCraft</a></p>\n` : ''}<p style="margin:0 0 24px">${link ? '或輸入' : '在登入畫面輸入'}<br><b style="font-size:28px;letter-spacing:4px">${code}</b></p>
<p style="margin:0;font-size:13px;color:#6c6c70">15 分鐘內有效。不是你要登入的話，不用理它。</p>
</div>`;
/** link 是空的就只寄數字 */
export const sendLogin = (to: string, code: string, link: string) => post!.sendMail({ from: m!.from, to, subject: `登入 TripCraft：${code}`, text: TEXT(code, link), html: HTML(code, link), headers: { 'Auto-Submitted': 'auto-generated' } }); // 程式寄的：收信的人設了休假回覆，才不會每次都回一封給你

/** 寄不出去的原因，講給管理的人聽 */
export function whyNot(e: unknown): string {
  const { code = '', message = '' } = e as { code?: string; message?: string };
  if (code === 'EAUTH') return `信箱或密碼不對。${/gmail/.test(m!.host) ? 'Gmail 要用應用程式密碼，不是平常登入的那組' : `看一下 ${m!.host} 的寄信密碼是哪一組`}`;
  if (/^(ECONN|ETIMEDOUT|ESOCKET|EDNS|ENOTFOUND|ETLS)/.test(code)) return `連不到 ${m!.host}:${m!.port}`;
  return (message || String(e)).replace(/[^\s<>]+@[^\s<>:;,]+/g, '…'); // 對方的主機常把收件人也寫進來，紀錄裡用不到
}
/** 是他的信箱不存在，不是我們寄不出去。5.1.7、5.1.8 說的是寄件的那一邊，5.1.0 什麼都有可能，都當作我們的事 */
export const nobody = (e: unknown) => { const { command, response = '' } = e as { command?: string; response?: string }; return command === 'RCPT TO' && /\b[45]\.1\.([12346]|10)\b/.test(response); };
/** 登得進信箱就回空的，登不進去回原因。不會真的寄信 */
export const tryMail = () => post!.verify().then(() => '', whyNot);
