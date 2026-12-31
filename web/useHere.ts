import { useEffect, useReducer } from 'react';
import { here, type Here } from '../shared/today.ts';
import type { Trip } from '../shared/trip.ts';

/** 現在在旅途的哪裡，不在旅途中是 null。每分鐘、和回到這一頁的時候重算 */
export function useHere(t: Trip | null | undefined): Here | null {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { const again = () => { if (!document.hidden) tick(); }, i = setInterval(again, 60_000); document.addEventListener('visibilitychange', again); return () => { clearInterval(i); document.removeEventListener('visibilitychange', again); }; }, []);
  return t ? here(t) : null;
}
