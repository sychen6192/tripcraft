import version from '../skill/VERSION?raw';
import mapJs from '../skill/assets/map.js?raw';
import pageJs from '../skill/assets/page.js?raw';
import template from '../skill/assets/template.html?raw';
import look from '../shared/look.css?raw';
import contract from '../skill/references/page-contract.md?raw';
import guide from '../skill/references/research-guide.md?raw';
import okinawa from '../skill/samples/okinawa-4d3n.trip.json';
import tainan from '../skill/samples/tainan-3d2n.trip.json';
import { renew } from '../shared/eg.ts';
import { FEEL, PAN, ROW } from '../shared/look.ts';
import { todayISO, type Trip } from '../shared/trip.ts';

export { contract, guide, look, template };
/** 匯出檔內聯的腳本，前兩段跟 skill 的 build.js 接法一樣 */
export const script = [mapJs, pageJs, PAN, ROW, FEEL].join('\n');
export const skillVersion = version.split(' ')[0];
const sample = (trip: unknown, note: string) => ({ title: (trip as Trip).title!, note, trip: renew(trip as Trip, todayISO()) });
export const samples: { title: string; note: string; trip: Trip }[] = [
  sample(tainan, '高鐵、夜市開市日、雨天備案'),
  sample(okinawa, '自駕、入境準備、日圓換算'),
];
