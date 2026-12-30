// 之前的樣子。每次請 AI 改之前、自己改了一陣子，主機都留一份（server/trips.ts 的 keep），挑一份換回去。
// 現在這份換掉之前也會留著，所以不用先問「確定嗎」，換錯了再挑一次就好。
import { useEffect, useRef, useState } from 'react';
import type { Trip } from '../shared/trip.ts';
import { api } from './cloud.ts';

interface Old { at: number; /** 誰接著改的，自己是空的 */ by: string; ai: boolean; days: number; stops: number }
const two = (n: number) => String(n).padStart(2, '0');
const when = (at: number) => { const d = new Date(at), ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400_000); return `${['今天', '昨天', '前天'][ago] ?? `${d.getMonth() + 1}/${d.getDate()}`} ${two(d.getHours())}:${two(d.getMinutes())}`; };

export function Before(p: { id: string; busy: boolean; onBack(t: Trip): void; /** 放在空的行程頁上：有才出現，自己帶標題 */ bare?: boolean }) {
  const [list, setList] = useState<Old[] | null>(null), [bad, setBad] = useState(''), [wait, setWait] = useState(false), /** 還開著。關掉就是不換了 */ open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  useEffect(() => { let on = true; void api<{ list: Old[] }>(`trips/${p.id}/past`).then(x => { if (on) setList(x.list); }, e => { if (on) setBad(e.message); }); return () => { on = false; }; }, [p.id]);
  const pick = async (x: Old) => { setWait(true); setBad(''); try { const { trip } = await api<{ trip: Trip }>(`trips/${p.id}/past/${x.at}`); if (open.current) p.onBack(trip); } catch (e) { setBad((e as Error).message); } setWait(false); };
  const rows = !!list?.length && <ul className="rows">{list.map(x => <li key={x.at}><button type="button" className="open" disabled={p.busy || wait} onClick={() => void pick(x)}><span className="t"><b>{when(x.at)}</b><small>{x.ai ? 'AI ' : x.by || '你'}改之前　{x.days} 天、{x.stops} 站</small></span></button></li>)}</ul>;
  if (p.bare) return rows && <section className="before"><h2>換回之前的樣子</h2>{rows}</section>;
  return <div>{rows}{list && !list.length && <p className="lead mid">還沒有。改過之後，改之前的樣子會留在這裡</p>}{bad && <p className="bad" role="alert">{bad}</p>}</div>;
}
