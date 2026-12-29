import { useEffect, useRef, useState, type FormEvent } from 'react';
import { enter, erase, leave, mailMe, rename, sent, social, useCloud, type Failed, type Me, type Person } from './cloud.ts';
import { Sheet } from './Sheet.tsx';
import { useStore } from './store.ts';
import { Bad, wrong, type Say } from './ui.tsx';

export const Face = ({ who }: { who: Person }) => <span className="face" title={who.name} aria-label={who.name}>{who.image && /^https:/.test(who.image) ? <img src={who.image} alt="" referrerPolicy="no-referrer" /> : [...who.name][0]?.toUpperCase()}</span>;

/** 登入：填信箱，按信裡的連結。why 是為什麼要登入，invite 是手上的邀請連結，bad 是剛才為什麼沒成功 */
export function Login(p: { why?: string; invite?: string; bad?: string; onClose(): void; onDone(): void }) {
  const { conf, me } = useCloud(), [to, setTo] = useState(p.bad ? '' : sent.get()), [f, setF] = useState({ email: '', code: '' }), [need, setNeed] = useState(false), [bad, setBad] = useState(p.bad ?? ''), [busy, setBusy] = useState(false), [digits, setDigits] = useState(''), [left, setLeft] = useState(0), form = useRef<HTMLFormElement>(null);
  const run = async (work: () => Promise<void>) => { setBad(''); setBusy(true); try { await work(); } catch (x) { setBad((x as Error).message); if ((x as Failed).code === 'NEED_CODE') setNeed(true); } setBusy(false); };
  const send = (email: string) => (/^\S+@\S+\.\S+$/.test(email) ? run(async () => { setLeft(await mailMe(email, { code: f.code, join: p.invite })); setTo(email); setDigits(''); }) : (setBad(email ? '信箱少打了一段，再看一下' : '先填信箱'), form.current?.querySelector('input')?.focus()));
  // 數字打錯時留著，整串選起來，重打就會蓋掉
  const type = (s: string) => { const d = s.replace(/\D/g, '').slice(0, 6); setDigits(d); setBad(''); if (d.length === 6 && !busy) void run(() => enter({ email: to, code: d })).then(() => form.current?.querySelector('input')?.select()); };
  useEffect(() => { if (me) p.onDone(); }, [me]); // 在別的分頁按了信裡的連結，這裡也會知道
  useEffect(() => { if (!left) return; const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t); }, [left]);
  // 換到下一步，或多出一格要填的時候，游標跟過去
  const step = (to ? 1 : 0) + (need ? 2 : 0), was = useRef(step); useEffect(() => { if (was.current !== step) { was.current = step; [...form.current?.querySelectorAll('input') ?? []].at(-1)?.focus(); } }, [step]);
  if (to) return <Sheet title="去收信" onClose={() => { sent.clear(); p.onClose(); }}>
    <p className="lead">信寄到 {to} 了，按裡面的連結就登入。</p>
    <form className="form" ref={form} onSubmit={e => e.preventDefault()}><div className="f"><label>或輸入信裡的 6 位數<input data-first className="digits" value={digits} onChange={e => type(e.target.value)} inputMode="numeric" autoComplete="one-time-code" enterKeyHint="done" {...wrong('lg-code', bad)} /></label><Bad id="lg-code" say={bad} /></div></form>
    <div className="pair"><button className="link" type="button" disabled={busy || left > 0} onClick={() => void send(to)}>{left ? `重寄（${left}）` : '重寄'}</button><button className="link" type="button" onClick={() => { sent.clear(); setTo(''); setBad(''); }}>換信箱</button></div>
  </Sheet>;
  const at = need && f.email ? 'code' : 'email';
  return <Sheet title="登入" onClose={p.onClose}>
    {p.why && <p className="lead">{p.why}</p>}
    {conf?.mail ? <form className="form" ref={form} noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); void send(f.email.trim()); }}>
      <div className="f"><label>信箱<input data-first type="email" autoComplete="email" inputMode="email" enterKeyHint="send" value={f.email} onChange={e => { setF({ ...f, email: e.target.value }); setBad(''); }} {...wrong('lg-email', at === 'email' && bad)} /></label><Bad id="lg-email" say={at === 'email' && bad} /></div>
      {need && <div className="f"><label>註冊碼<input autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="send" value={f.code} onChange={e => { setF({ ...f, code: e.target.value }); setBad(''); }} {...wrong('lg-need', at === 'code' && bad)} /></label><Bad id="lg-need" say={at === 'code' && bad} /></div>}
      <button className="btn main" disabled={busy}>{busy ? '寄送中' : '寄登入連結給我'}</button>
    </form> : <><Bad id="lg-no" say={bad} />{!conf?.google && !conf?.line && <p className="lead">這裡還不能寄信。請管理的人給你登入連結。</p>}</>}
    {(['google', 'line'] as const).map(w => conf?.[w] && <button key={w} className="btn" type="button" onClick={() => void run(() => social(w, p.invite ?? f.code))}>用 {w === 'line' ? 'LINE' : 'Google'} 登入</button>)}
    <p className="hint">登入就是同意<a href="./terms">使用條款</a>和<a href="./privacy">隱私權說明</a>。</p>
  </Sheet>;
}

/** 帳號面板裡的東西：我是誰、改名字、登出，帶走資料、刪帳號 */
export function Account(p: { me: Me; toast: Say; onOut(): void }) {
  const { auto } = useCloud(), { list } = useStore(), [name, setName] = useState<string | null>(null), [bad, setBad] = useState(''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), { me } = p, own = list.filter(r => r.rev && !r.by), shared = own.filter(r => r.others).length;
  const save = async (e: FormEvent) => { e.preventDefault(); if (!name!.trim()) return setBad('名字不能空白'); try { await rename(name!.trim()); setName(null); setBad(''); } catch (x) { setBad((x as Error).message); } };
  const gone = async () => { setBad(''); setBusy(true); try { await erase(); p.onOut(); p.toast('帳號刪掉了'); } catch (x) { setBad((x as Error).message); setBusy(false); } };
  return <section className="acct">
    <div className="rows"><div className="who"><Face who={me} /><span><b>{me.name}</b><small>{me.email.endsWith('@line.invalid') ? '用 LINE 登入' : me.email}</small></span></div>
      {name === null && !sure && <div className="who-do"><button className="link" type="button" onClick={() => setName(me.name)}>改名字</button>{auto ? <small>Tailscale 自動登入</small> : <button className="link" type="button" onClick={() => { p.onOut(); void leave().then(() => p.toast('登出了。再登入，行程就會回來')); }}>登出</button>}</div>}
      {name === null && <div className="who-do"><a className="link" href="./api/me/data" download>下載我的資料</a>{!sure && <button className="link" type="button" onClick={() => setSure(true)}>刪除帳號</button>}</div>}</div>
    {sure && <div className="form"><p className="lead">{own.length > shared && `${own.length - shared} 份行程、`}跟 AI 的對話、自己的帳都會刪掉，救不回來。{shared > 0 && `跟別人一起編的 ${shared} 份會留給他們。`}{auto && '下次從 Tailscale 打開，會再開一個新的帳號。'}</p><Bad id="ac-gone" say={bad} /><button className="btn no" type="button" disabled={busy} onClick={() => void gone()}>{busy ? '刪除中' : '確定刪除'}</button><button className="btn" type="button" autoFocus onClick={() => { setSure(false); setBad(''); }}>先不要</button></div>}
    {name !== null && <form className="form" noValidate onSubmit={e => void save(e)}><div className="f"><label>名字<input autoFocus maxLength={40} autoComplete="nickname" enterKeyHint="done" value={name} onChange={e => { setName(e.target.value); setBad(''); }} {...wrong('ac-name', bad)} /></label><Bad id="ac-name" say={bad} /></div><button className="btn main">存起來</button></form>}
  </section>;
}
