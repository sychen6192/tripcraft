import { useEffect, useState } from 'react';
import { Face } from './Account.tsx';
import { api, cloud, useCloud, type Person } from './cloud.ts';
import { OUTSIDE } from './platform.ts';
import { Icon, land } from './ui.tsx';

interface Info { links: Partial<Record<'view' | 'edit', { token: string; seen: number }>>; people: Person[]; role: 'owner' | 'edit' }
/** 分享出去的網址。只看的可以走另外公開的網址；邀請編輯的要打得開 app 本身 */
const urlOf = (kind: 'view' | 'edit', token: string) => { const c = cloud.conf, app = c?.url ?? location.origin; return kind === 'view' ? `${c?.share ?? app}/t/${token}` : `${app}/?join=${token}&${OUTSIDE}`; };
export async function copyText(s: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(s); return true; } catch { /* 用 http 連內網 IP 時瀏覽器不給剪貼簿，換舊的方法 */ }
  const had = document.activeElement as HTMLElement | null, t = document.createElement('textarea'); t.value = s; t.style.cssText = 'position:fixed;opacity:0'; (document.querySelector('dialog[open]') ?? document.body).append(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* 真的不行 */ } t.remove(); had?.focus?.(); return ok;
}

export function Share(p: { id: string; title: string; saved: boolean; /** 行程裡有訂位代號 */ secret: boolean; onLogin(why: string): void }) {
  const { me, conf } = useCloud(), [info, setInfo] = useState<Info | null>(null), [bad, setBad] = useState(''), [sure, setSure] = useState(''), /** 剛複製好的是哪一個 */ [done, setDone] = useState('');
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(''), 2400); return () => clearTimeout(t); }, [done]);
  const run = (x: Promise<Info>) => x.then(i => { setInfo(i); setBad(''); }, e => setBad(e.message)), /** 按完之後那顆會換掉，焦點留在同一組 */ stay = (kind: string) => land(() => document.querySelector<HTMLElement>(`[data-kind=${kind}] .do`));
  useEffect(() => { if (me && p.saved) void run(api(`trips/${p.id}/share`)); }, [me?.id, p.id, p.saved]);
  if (!conf) return null;
  if (!me) return <section><h3>給別人看</h3><div className="rows"><button type="button" className="open do" onClick={() => p.onLogin('登入後就能分享。')}><Icon n="link" /><span className="t">登入後產生連結</span></button></div></section>;
  if (!p.saved) return <p className="lead">還在存到雲端，等一下就能分享</p>;
  const send = async (kind: 'view' | 'edit', token: string) => {
    const url = urlOf(kind, token), text = kind === 'view' ? p.title : `一起排「${p.title}」`;
    if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ title: text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    if (await copyText(url)) { setDone(kind); setBad(''); } else setBad('這裡不能自動複製，長按上面的連結自己複製');
  };
  const make = async (kind: 'view' | 'edit') => { try { const i = await api<Info>(`trips/${p.id}/share`, 'POST', { role: kind }); setInfo(i); setBad(''); await send(kind, i.links[kind]!.token); stay(kind); } catch (e) { setBad((e as Error).message); } };
  const box = (kind: 'view' | 'edit', name: string) => {
    const l = info?.links[kind], note = l && sure === kind ? (kind === 'view' ? '收回後，這個連結就打不開了' : '收回後不能再加入，已經加入的人還在') : kind === 'edit' ? '' : [p.secret && '訂位代號也看得到', l?.seen && `看過 ${l.seen} 次`].filter(Boolean).join('　'); return <section data-kind={kind}>
      <h3>{name}</h3>
      <ul className="rows">{l ? <><li><input className="url" readOnly aria-label={name + '的連結'} value={urlOf(kind, l.token)} onFocus={e => e.target.select()} /></li>
        <li><button type="button" className="open do" onClick={() => void send(kind, l.token)}><Icon n={done === kind ? 'check' : 'share'} /><span className="t">{done === kind ? '複製好了' : '傳出去'}</span></button></li>
        <li><button type="button" className="open no" onClick={() => (sure === kind ? (setSure(''), void run(api(`trips/${p.id}/share/${kind}`, 'DELETE')).then(() => stay(kind))) : setSure(kind))}><Icon n="x" /><span className="t">{sure === kind ? '確定收回' : '收回連結'}</span></button></li></>
        : <li><button type="button" className="open do" disabled={!info && !bad} onClick={() => void make(kind)}><Icon n={kind === 'view' ? 'link' : 'people'} /><span className="t">{kind === 'view' ? '產生連結' : '產生邀請連結'}</span></button></li>}</ul>
      {note && <p className="hint">{note}</p>}
    </section>;
  };
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname) && !conf.url;
  return <>
    {box('view', '給別人看')}
    {box('edit', '一起編輯')}
    {info && info.people.length > 1 && <ul className="rows folk">{info.people.map(x => <li key={x.id}><Face who={x} bare /><span className="t">{x.name}{x.id === me.id ? '（你）' : ''}{x.role === 'owner' && <small>建立的人</small>}</span>
      {info.role === 'owner' && x.role !== 'owner' && <button type="button" className="sure" onClick={() => (sure === x.id ? (setSure(''), void run(api(`trips/${p.id}/people/${x.id}`, 'DELETE'))) : setSure(x.id))}>{sure === x.id ? '確定移除' : '移除'}</button>}</li>)}</ul>}
    {info?.links.edit && info.people.some(x => x.id === sure) && <p className="hint">邀請連結會一起收回，他才不能再加入</p>}
    {local && <p className="hint">這個網址只有這台電腦打得開，先用 Tailscale 的網址打開再分享</p>}
    {bad && <p className="bad" role="alert">{bad}</p>}<p className="sr" role="status">{done && '連結複製好了'}</p>
  </>;
}
