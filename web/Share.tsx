import { useEffect, useState } from 'react';
import { Face } from './Account.tsx';
import { api, cloud, useCloud, type Person } from './cloud.ts';
import { Icon } from './ui.tsx';

interface Info { links: Partial<Record<'view' | 'edit', { token: string; seen: number }>>; people: Person[]; role: 'owner' | 'edit' }
/** 分享出去的網址。只看的可以走另外公開的網址；邀請編輯的要打得開 app 本身 */
const urlOf = (kind: 'view' | 'edit', token: string) => { const c = cloud.conf, app = c?.url ?? location.origin; return kind === 'view' ? `${c?.share ?? app}/t/${token}` : `${app}/?join=${token}`; };
export async function copyText(s: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(s); return true; } catch { /* 用 http 連內網 IP 時瀏覽器不給剪貼簿，換舊的方法 */ }
  const t = document.createElement('textarea'); t.value = s; t.style.cssText = 'position:fixed;opacity:0'; (document.querySelector('dialog[open]') ?? document.body).append(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* 真的不行 */ } t.remove(); return ok;
}

export function Share(p: { id: string; title: string; saved: boolean; onLogin(why: string): void; toast(s: string): void }) {
  const { me, conf } = useCloud(), [info, setInfo] = useState<Info | null>(null), [bad, setBad] = useState(''), [sure, setSure] = useState('');
  const run = (x: Promise<Info>) => x.then(i => { setInfo(i); setBad(''); }, e => setBad(e.message));
  useEffect(() => { if (me && p.saved) void run(api(`trips/${p.id}/share`)); }, [me?.id, p.id, p.saved]);
  if (!conf) return null;
  if (!me) return <><h3>分享</h3><button type="button" className="btn red" onClick={() => p.onLogin('登入後就能給別人一個連結，之後改了什麼，對方看到的都是最新的。')}><Icon n="link" />登入後產生連結</button></>;
  if (!p.saved) return <><h3>分享</h3><p style={{ margin: 0 }}>還在存到雲端，連上網路後就能分享。</p></>;
  const send = async (kind: 'view' | 'edit', token: string) => {
    const url = urlOf(kind, token), text = kind === 'view' ? p.title : `一起排「${p.title}」`;
    if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ title: text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    p.toast((await copyText(url)) ? '連結複製好了' : '這裡不能自動複製，請長按連結自己複製');
  };
  const make = async (kind: 'view' | 'edit') => { try { const i = await api<Info>(`trips/${p.id}/share`, 'POST', { role: kind }); setInfo(i); setBad(''); await send(kind, i.links[kind]!.token); } catch (e) { setBad((e as Error).message); } };
  const box = (kind: 'view' | 'edit', name: string, note: string) => {
    const l = info?.links[kind]; return <div className="lk">
      <h3>{name}</h3>
      {l ? <><input readOnly aria-label={name + '的連結'} value={urlOf(kind, l.token)} onFocus={e => e.target.select()} />
        <div className="two"><button type="button" className={kind === 'view' ? 'btn red' : 'btn'} onClick={() => void send(kind, l.token)}><Icon n="link" />傳出去</button>
          <button type="button" className="btn" onClick={() => (sure === kind ? (setSure(''), void run(api(`trips/${p.id}/share/${kind}`, 'DELETE'))) : setSure(kind))}>{sure === kind ? '確定收回' : '收回'}</button></div>
        <p>{kind === 'view' && l.seen ? `看過 ${l.seen} 次。` : ''}{sure === kind ? (kind === 'view' ? '收回後，拿到連結的人就看不到了。' : '收回後就不能再加入；已經加入的人還在。') : note}</p></>
        : <><button type="button" className={kind === 'view' ? 'btn red' : 'btn'} disabled={!info && !bad} onClick={() => void make(kind)}><Icon n={kind === 'view' ? 'link' : 'people'} />{kind === 'view' ? '產生連結' : '產生邀請連結'}</button><p>{note}</p></>}
    </div>;
  };
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname) && !conf.url;
  return <>
    {box('view', '給別人看', '不用登入，打開就是最新的。訂位代號這類資訊也看得到。')}
    {box('edit', '一起編輯', '對方登入後就能一起改，誰改了什麼會馬上看到。')}
    {info && info.people.length > 1 && <ul className="folk">{info.people.map(x => <li key={x.id}><Face who={x} /><span>{x.name}{x.id === me.id ? '（你）' : ''}{x.role === 'owner' && <small>建立的人</small>}</span>
      {info.role === 'owner' && x.role !== 'owner' && <button type="button" className="sure" onClick={() => (sure === x.id ? (setSure(''), void run(api(`trips/${p.id}/people/${x.id}`, 'DELETE'))) : setSure(x.id))}>{sure === x.id ? '確定移除' : '移除'}</button>}</li>)}</ul>}
    {local && <p>你現在用的網址只有這台電腦打得開。要給別人，先用 Tailscale 或其他網址打開再分享。</p>}
    {bad && <p className="bad" role="alert">{bad}</p>}
  </>;
}
