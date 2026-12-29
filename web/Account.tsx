import { useEffect, useRef, useState, type FormEvent } from 'react';
import { enter, leave, mailMe, rename, sent, social, useCloud, type Failed, type Person } from './cloud.ts';
import { Sheet } from './Sheet.tsx';
import { useStore } from './store.ts';

export const Face = ({ who }: { who: Person }) => <span className="face" title={who.name} aria-label={who.name}>{who.image && /^https:/.test(who.image) ? <img src={who.image} alt="" referrerPolicy="no-referrer" /> : [...who.name][0]?.toUpperCase()}</span>;

/** 登入：填信箱，按信裡的連結。why 是為什麼要登入，invite 是手上的邀請連結，bad 是剛才為什麼沒成功 */
export function Login(p: { why?: string; invite?: string; bad?: string; onClose(): void; onDone(): void }) {
  const { conf, me } = useCloud(), [to, setTo] = useState(p.bad ? '' : sent.get()), [f, setF] = useState({ email: '', code: '' }), [need, setNeed] = useState(false), [bad, setBad] = useState(p.bad ?? ''), [busy, setBusy] = useState(false), [digits, setDigits] = useState(''), [left, setLeft] = useState(0), form = useRef<HTMLFormElement>(null);
  const run = async (work: () => Promise<void>) => { setBad(''); setBusy(true); try { await work(); } catch (x) { setBad((x as Error).message); if ((x as Failed).code === 'NEED_CODE') setNeed(true); } setBusy(false); };
  const send = (email: string) => run(async () => { setLeft(await mailMe(email, { code: f.code, join: p.invite })); setTo(email); setDigits(''); });
  const type = (s: string) => { const d = s.replace(/\D/g, '').slice(0, 6); setDigits(d); setBad(''); if (d.length === 6 && !busy) void run(() => enter({ email: to, code: d })).then(() => setDigits('')); };
  useEffect(() => { if (me) p.onDone(); }, [me]); // 在別的分頁按了信裡的連結，這裡也會知道
  useEffect(() => { if (!left) return; const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t); }, [left]);
  // 換到下一步，或多出一格要填的時候，游標跟過去
  const step = (to ? 1 : 0) + (need ? 2 : 0), was = useRef(step); useEffect(() => { if (was.current !== step) { was.current = step; form.current?.querySelector<HTMLInputElement>('label:last-of-type input')?.focus(); } }, [step]);
  if (to) return <Sheet title="去收信" onClose={() => { sent.clear(); p.onClose(); }}>
    <p className="lead">信寄到 {to} 了，按裡面的連結就登入。</p>
    <form className="form" ref={form} onSubmit={e => e.preventDefault()}><label>或輸入信裡的 6 位數<input data-first className="digits" value={digits} onChange={e => type(e.target.value)} inputMode="numeric" autoComplete="one-time-code" /></label>{bad && <p className="bad" role="alert">{bad}</p>}</form>
    <div className="pair"><button className="link" type="button" disabled={busy || left > 0} onClick={() => void send(to)}>{left ? `重寄（${left}）` : '重寄'}</button><button className="link" type="button" onClick={() => { sent.clear(); setTo(''); setBad(''); }}>換信箱</button></div>
  </Sheet>;
  return <Sheet title="登入" onClose={p.onClose}>
    {p.why && <p className="lead">{p.why}</p>}
    {conf?.mail ? <form className="form" ref={form} onSubmit={(e: FormEvent) => { e.preventDefault(); void send(f.email.trim()); }}>
      <label>信箱<input data-first type="email" autoComplete="email" inputMode="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></label>
      {need && <label>註冊碼<input autoComplete="off" required value={f.code} onChange={e => setF({ ...f, code: e.target.value })} /></label>}
      {bad && <p className="bad" role="alert">{bad}</p>}
      <button className="btn main" disabled={busy}>{busy ? '寄送中' : '寄登入連結給我'}</button>
    </form> : <>{bad && <p className="bad" role="alert">{bad}</p>}{!conf?.google && !conf?.line && <p className="lead">這裡還不能寄信。請管理的人給你登入連結。</p>}</>}
    {(['google', 'line'] as const).map(w => conf?.[w] && <button key={w} className="btn" type="button" onClick={() => void run(() => social(w, p.invite ?? f.code))}>用 {w === 'line' ? 'LINE' : 'Google'} 登入</button>)}
    <p className="hint">登入就是同意<a href="./terms">使用條款</a>和<a href="./privacy">隱私權說明</a>。</p>
  </Sheet>;
}

/** 選單底下的帳號區 */
export function Account(p: { onLogin(): void; /** 確定要刪帳號 */ onErase(): void; toast(s: string): void }) {
  const { me, auto, conf } = useCloud(), { list } = useStore(), [name, setName] = useState<string | null>(null), [bad, setBad] = useState(''), [sure, setSure] = useState(false), mine = list.filter(r => r.rev && !r.by), shared = mine.filter(r => r.others).length;
  if (!conf) return null;
  if (!me) return <section className="acct"><button className="btn" type="button" onClick={p.onLogin}>登入</button></section>;
  const save = async (e: FormEvent) => { e.preventDefault(); try { await rename(name!); setName(null); setBad(''); } catch (x) { setBad((x as Error).message); } };
  return <section className="acct">
    <div className="rows"><div className="who"><Face who={me} /><span><b>{me.name}</b><small>{me.email.endsWith('@line.invalid') ? '用 LINE 登入' : me.email}</small></span></div>
      {name === null && !sure && <div className="who-do"><button className="link" type="button" onClick={() => setName(me.name)}>改名字</button>{auto ? <small>Tailscale 自動登入</small> : <button className="link" type="button" onClick={() => void leave().then(() => p.toast('登出了。再登入，行程就會回來'))}>登出</button>}</div>}
      {name === null && <div className="who-do"><a className="link" href="./api/me/data" download>下載我的資料</a>{!sure && <button className="link" type="button" onClick={() => setSure(true)}>刪除帳號</button>}</div>}</div>
    {sure && <div className="form"><p className="lead">{mine.length > shared && `${mine.length - shared} 份行程、`}跟 AI 的對話、自己的帳都會刪掉，救不回來。{shared > 0 && `跟別人一起編的 ${shared} 份會留給他們。`}{auto && '下次從 Tailscale 打開，會再開一個新的帳號。'}</p><button className="btn no" type="button" onClick={p.onErase}>確定刪除</button><button className="btn" type="button" autoFocus onClick={() => setSure(false)}>先不要</button></div>}
    {name !== null && <form className="form" onSubmit={e => void save(e)}><label>名字<input autoFocus required maxLength={40} autoComplete="nickname" value={name} onChange={e => setName(e.target.value)} /></label>{bad && <p className="bad" role="alert">{bad}</p>}<button className="btn main">存起來</button></form>}
  </section>;
}
