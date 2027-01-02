import { useEffect, useRef, useState, type FormEvent } from 'react';
import { enter, erase, leave, mailMe, owing, rename, sent, social, useCloud, type Failed, type LoginConf, type Me, type Person } from './cloud.ts';
import { feel } from './feel.tsx';
import { inside, OUTSIDE } from './platform.ts';
import { Drop, Sheet } from './Sheet.tsx';
import { useStore } from './store.ts';
import { Bad, Icon, wrong, type Say } from './ui.tsx';

/** 頭像。bare：旁邊已經寫了名字，不用再唸一次 */
export const Face = ({ who, bare }: { who: Person; bare?: boolean }) => <span className="face" {...(bare ? { 'aria-hidden': true } : { title: who.name, 'aria-label': who.name, role: 'img' })}>{who.image && /^https:/.test(who.image) ? <img src={who.image} alt="" referrerPolicy="no-referrer" /> : [...who.name][0]?.toUpperCase()}</span>;

/** 登入：填信箱，按信裡的連結。why 是為什麼要登入，invite 是手上的邀請連結，bad 是剛才為什麼沒成功，said 是首頁打到一半的那句。conf 是主機說能怎麼登入，cloud 那份要等問到是誰才有 */
export function Login(p: { conf?: LoginConf | null; why?: string; invite?: string; bad?: string; said?: string; onClose(): void; onDone(): void }) {
  const { conf: known, me } = useCloud(), conf = known ?? p.conf, link = conf?.link !== false, [to, setTo] = useState(p.bad ? '' : sent.get()), [f, setF] = useState({ email: '', code: '' }), [need, setNeed] = useState(false), [bad, setBad] = useState(p.bad ?? ''), [busy, setBusy] = useState(false), [digits, setDigits] = useState(''), [left, setLeft] = useState(0), form = useRef<HTMLFormElement>(null);
  const run = async (work: () => Promise<void>) => { setBad(''); setBusy(true); try { await work(); } catch (x) { setBad((x as Error).message); if ((x as Failed).code === 'NEED_CODE') setNeed(true); } setBusy(false); };
  const send = (email: string) => (/^\S+@\S+\.\S+$/.test(email) ? run(async () => { setLeft(await mailMe(email, { code: f.code, join: p.invite, said: p.said })); setTo(email); setDigits(''); }) : (setBad(email ? '信箱少打了一段，再看一下' : '先填信箱'), form.current?.querySelector('input')?.focus()));
  // 數字打錯時留著，整串選起來，重打就會蓋掉。輸入法打出來的全形數字也算
  const type = (s: string) => { const d = s.normalize('NFKC').replace(/\D/g, '').slice(0, 6); setDigits(d); setBad(''); if (d.length === 6 && !busy) void run(() => enter({ email: to, code: d })).then(() => form.current?.querySelector('input')?.select()); };
  useEffect(() => { if (me) { feel('done'); p.onDone(); } }, [me]); // 在別的分頁按了信裡的連結，這裡也會知道
  useEffect(() => { if (!left) return; const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t); }, [left]);
  // 換到下一步，或多出一格要填的時候，游標跟過去
  const step = (to ? 1 : 0) + (need ? 2 : 0), was = useRef(step); useEffect(() => { if (was.current !== step) { was.current = step; [...form.current?.querySelectorAll('input') ?? []].at(-1)?.focus(); } }, [step]);
  if (to) return <Sheet title="去收信" step onClose={() => { sent.clear(); p.onClose(); }}>
    <form className="form" ref={form} onSubmit={e => e.preventDefault()}>
      <p className="lead">信寄到 {to} 了，{link ? '按裡面的連結就登入' : '裡面有一組 6 位數'}。</p>
      <div><h3><label htmlFor="lg-digits">{link && '或'}輸入信裡的 6 位數</label></h3><div className="rows"><input id="lg-digits" data-first className="digits" value={digits} onChange={e => type(e.target.value)} inputMode="numeric" autoComplete="one-time-code" enterKeyHint="done" {...wrong('lg-code', bad)} /></div><Bad id="lg-code" say={bad} /></div>
      <div><div className="rows"><button className="open do" type="button" disabled={busy || left > 0} onClick={() => void send(to)}><span className="t">{left ? `重寄（${left}）` : '重寄'}</span></button><button className="open do" type="button" onClick={() => { sent.clear(); setTo(''); setBad(''); }}><span className="t">換信箱</span></button></div><p className="hint">沒看到的話，找一下垃圾郵件。</p></div>
    </form>
  </Sheet>;
  const at = need && f.email ? 'code' : 'email';
  return <Sheet title="登入" step onClose={p.onClose}>
    {p.why && <p className="lead">{p.why}</p>}
    {conf?.mail ? <form className="form" ref={form} noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); void send(f.email.trim()); }}>
      <div><div className="rows"><label className="fr"><span>信箱</span><input data-first type="email" placeholder="name@example.com" autoComplete="email" inputMode="email" enterKeyHint="send" value={f.email} onChange={e => { setF({ ...f, email: e.target.value }); setBad(''); }} {...wrong('lg-email', at === 'email' && bad)} /></label>
        {need && <label className="fr"><span>註冊碼</span><input autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="send" value={f.code} onChange={e => { setF({ ...f, code: e.target.value }); setBad(''); }} {...wrong('lg-need', at === 'code' && bad)} /></label>}</div><Bad id="lg-email" say={at === 'email' && bad} /><Bad id="lg-need" say={at === 'code' && bad} /></div>
      <button className="btn main" disabled={busy}>{busy ? '寄送中' : link ? '寄登入連結給我' : '寄登入信給我'}</button>
    </form> : <><Bad id="lg-no" say={bad} />{conf && !conf.google && !conf.line && <p className="lead">這裡還不能寄信。請管理員給你登入連結。</p>}</>}
    {(['google', 'line'] as const).map(w => conf?.[w] && (w === 'line' || inside !== 'app') && <button key={w} className="btn" type="button" onClick={() => { if (w === 'google' && inside) location.href = `./?${p.invite ? `join=${encodeURIComponent(p.invite)}&` : ''}${OUTSIDE}`; else void run(() => social(w, p.invite ?? f.code)); }}>用 {w === 'line' ? 'LINE' : 'Google'} 登入</button>)}
    {conf?.google && inside === 'app' && <p className="hint">{conf.mail ? '這個 App 裡不能用 Google 登入。信箱填同一個，就是同一個帳號。' : '這個 App 裡不能用 Google 登入，改用 Safari 或 Chrome 打開。'}</p>}
    <p className="hint">登入就是同意<a href="./terms">使用條款</a>和<a href="./privacy">隱私權說明</a>。</p>
  </Sheet>;
}

/** 帳號面板裡的東西：我是誰、改名字、帶走資料、刪帳號、登出。名字改完離開那一格就算數 */
export function Account(p: { me: Me; toast: Say; onOut(): void }) {
  const { auto } = useCloud(), { list } = useStore(), { me } = p, [name, setName] = useState(me.name), [bad, setBad] = useState(''), [sure, setSure] = useState(false), [lose, setLose] = useState<'' | 'one' | 'all'>(''), [busy, setBusy] = useState(false), [stay, setStay] = useState(''), saved = useRef(me.name), own = list.filter(r => r.rev && !r.by), shared = own.filter(r => r.others).length;
  const save = async () => { const v = name.trim(); if (!v || v === saved.current) return setName(saved.current); try { await rename(v); saved.current = v; setBad(''); p.toast('名字改好了'); } catch (x) { setBad((x as Error).message); } };
  const gone = async () => { setStay(''); setBusy(true); try { await erase(); p.onOut(); p.toast('帳號刪掉了'); } catch (x) { setStay((x as Error).message); setBusy(false); setSure(false); } };
  /** 還沒送上去的先送。送不上去的登出就不見了，先問過 */
  const bye = async (how: 'one' | 'all', ok = false) => {
    setStay(''); setBusy(true);
    try {
      if (!ok && (await owing())) return setLose(how); if (how === 'all') { await leave(true); p.onOut(); return p.toast('每一台裝置都登出了'); }
      p.onOut(); p.toast((await leave()) ? '登出了。再登入，行程就會回來' : '這台的行程收掉了，有網路時會自動登出');
    } catch (x) { setLose(''); setStay((x as Error).message); } finally { setBusy(false); }
  };
  return <div className="form acct">
    <div className="rows"><div className="who"><Face who={me} bare /><span><b>{me.name}</b><small>{me.email.endsWith('@line.invalid') ? '用 LINE 登入' : me.email}</small></span></div></div>
    <div><div className="rows"><label className="fr"><span>名字</span><input maxLength={40} autoComplete="nickname" enterKeyHint="done" value={name} onChange={e => { setName(e.target.value); setBad(''); }} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} onBlur={() => void save()} /></label></div>{bad && <p className="bad" role="alert">{bad}</p>}</div>
    <div><div className="rows"><a className="open do" href="./api/me/data" download><Icon n="down" /><span className="t">下載我的資料</span></a><button className="open no" type="button" onClick={() => setSure(true)}><Icon n="x" /><span className="t">刪除帳號</span></button></div>{stay && <p className="bad" role="alert">{stay}</p>}</div>
    {auto ? <p className="hint">Tailscale 自動登入</p> : <div className="rows"><button className="open del" type="button" disabled={busy} onClick={() => void bye('one')}>登出</button><button className="open del" type="button" disabled={busy} onClick={() => void bye('all')}>登出所有裝置</button></div>}
    {lose && <Drop say="登出？" no="取消" yes="登出" busy={busy} onNo={() => setLose('')} onYes={() => void bye(lose, true)}>有修改還沒存上雲端，登出就不見了。</Drop>}
    {sure && <Drop say="刪除帳號？" no="取消" yes={busy ? '刪除中' : '刪除'} busy={busy} onNo={() => setSure(false)} onYes={() => void gone()}>{own.length > shared && `${own.length - shared} 份行程、`}跟 AI 的對話、自己的帳都會刪掉，救不回來。{shared > 0 && `跟別人一起編的 ${shared} 份會留給他們。`}{auto && '下次從 Tailscale 打開，會再開一個新的帳號。'}</Drop>}
  </div>;
}
