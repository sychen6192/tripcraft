import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { enter, leave, savePassword, social, useCloud, type Person } from './cloud.ts';
import { Icon } from './ui.tsx';

/** go：手機鍵盤會蓋住表單最下面的按鈕，標題旁邊再放一顆 */
export function Sheet(p: { title: string; onClose(): void; children: ReactNode; wide?: boolean; go?: { form: string; label: string } }) {
  const d = useRef<HTMLDialogElement>(null); useEffect(() => { d.current!.showModal(); (d.current!.querySelector<HTMLElement>('[data-first]') ?? d.current!.querySelector('h2'))?.focus(); }, []);
  return <dialog className={p.wide ? 'sheet wide' : 'sheet'} ref={d} onClose={p.onClose} onClick={e => e.target === d.current && p.onClose()} aria-label={p.title}><div className="in">
    <header><h2 tabIndex={-1}>{p.title}</h2>{p.go && <button className="link quick" type="submit" form={p.go.form}>{p.go.label}</button>}<button className="icon" type="button" aria-label="關閉" onClick={p.onClose}><Icon n="x" /></button></header>{p.children}
  </div></dialog>;
}
export const Face = ({ who }: { who: Person }) => <span className="face" title={who.name} aria-label={who.name}>{who.image && /^https:/.test(who.image) ? <img src={who.image} alt="" referrerPolicy="no-referrer" /> : [...who.name][0]?.toUpperCase()}</span>;

/** 登入或開帳號。why 是為什麼要登入，invite 是手上的邀請連結，bad 是剛才為什麼沒成功 */
export function Login(p: { why?: string; invite?: string; bad?: string; up?: boolean; onClose(): void; onDone(): void }) {
  const { conf } = useCloud(), [mode, setMode] = useState<'in' | 'up'>(p.invite || p.up ? 'up' : 'in'), [f, setF] = useState({ email: '', password: '', name: '', code: '' }), [bad, setBad] = useState(p.bad ?? ''), [busy, setBusy] = useState(false);
  const field = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }), required: true });
  const go = async (e: FormEvent) => { e.preventDefault(); setBad(''); setBusy(true); try { await enter({ mode, ...f, code: p.invite ?? f.code }); p.onDone(); } catch (x) { setBad((x as Error).message); setBusy(false); } };
  const via = async (w: 'google' | 'line') => { setBad(''); try { await social(w, p.invite ?? f.code); } catch (x) { setBad((x as Error).message); } };
  const up = mode === 'up', needCode = up && conf?.code && !p.invite;
  return <Sheet title={up ? '開一個帳號' : '登入'} onClose={p.onClose}>
    <p className="lead">{p.why ?? '登入後，手機和電腦看到的是同一批行程，也能分享和一起編輯。'}</p>
    {(conf?.google || conf?.line) && <>{conf.google && <button className="btn" type="button" onClick={() => void via('google')}>用 Google 登入</button>}{conf.line && <button className="btn" type="button" onClick={() => void via('line')}>用 LINE 登入</button>}<p className="or">或用信箱</p></>}
    <form className="form" onSubmit={e => void go(e)}>
      {up && <label>怎麼稱呼你<input data-first {...field('name')} autoComplete="nickname" maxLength={40} /></label>}
      <label>信箱<input {...(!up && { 'data-first': true })} {...field('email')} type="email" autoComplete="username" inputMode="email" /></label>
      <label>密碼{up && '（8 個字以上）'}<input {...field('password')} type="password" autoComplete={up ? 'new-password' : 'current-password'} minLength={up ? 8 : undefined} /></label>
      {needCode && <label>註冊碼<input {...field('code')} autoComplete="off" /></label>}
      {bad && <p className="bad" role="alert">{bad}</p>}
      <button className="btn red" disabled={busy}>{busy ? '等一下' : up ? '開帳號' : '登入'}</button>
    </form>
    <button className="link" type="button" onClick={() => { setMode(up ? 'in' : 'up'); setBad(''); }}>{up ? '已經有帳號，直接登入' : '還沒有帳號，開一個'}</button>
    {!up && <p className="where">忘記密碼的話，請管理這個網站的人幫你重設。</p>}
  </Sheet>;
}

/** 選單底下的帳號區 */
export function Account(p: { onLogin(): void; toast(s: string): void }) {
  const { me, auto, password, conf } = useCloud(), [set, setSet] = useState(false), [pw, setPw] = useState({ old: '', next: '' }), [bad, setBad] = useState('');
  if (!conf) return null;
  if (!me) return <div className="acct"><button className="btn" type="button" onClick={p.onLogin}><Icon n="user" />登入</button><p className="where">登入後換手機也看得到，還能分享給別人、一起編輯。</p></div>;
  const save = async (e: FormEvent) => { e.preventDefault(); try { await savePassword(pw.next, pw.old); setSet(false); setPw({ old: '', next: '' }); setBad(''); p.toast('密碼設好了'); } catch (x) { setBad((x as Error).message); } };
  return <div className="acct">
    <div className="who"><Face who={me} /><span><b>{me.name}</b><small>{me.email.endsWith('@line.invalid') ? '用 LINE 登入' : me.email}</small></span></div>
    {auto && <p className="where">你是從 Tailscale 連進來的，所以不用登入。{!password && '想在外面也能登入，可以設一組密碼。'}</p>}
    {set ? <form className="form" onSubmit={e => void save(e)}>
      {password && <label>目前的密碼<input type="password" autoComplete="current-password" required value={pw.old} onChange={e => setPw({ ...pw, old: e.target.value })} /></label>}
      <label>新密碼（8 個字以上）<input type="password" autoComplete="new-password" minLength={8} required value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })} /></label>
      {bad && <p className="bad" role="alert">{bad}</p>}<button className="btn red">存起來</button>
    </form> : <div className="two"><button className="link" type="button" onClick={() => setSet(true)}>{password ? '改密碼' : '設一組密碼'}</button>{!auto && <button className="link" type="button" onClick={() => void leave().then(() => p.toast('登出了，這台裝置上的行程也收掉了'))}>登出</button>}</div>}
  </div>;
}
