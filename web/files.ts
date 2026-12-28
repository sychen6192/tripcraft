import contract from '../skill/references/page-contract.md?raw';
import guide from '../skill/references/research-guide.md?raw';
import template from '../skill/assets/template.html?raw';
import mapJs from '../skill/assets/map.js?raw';
import okinawa from '../skill/samples/okinawa-4d3n.trip.json';
import tainan from '../skill/samples/tainan-3d2n.trip.json';
import type { Trip } from '../shared/trip.ts';

export { contract, guide, mapJs, template };
export const samples: { title: string; note: string; trip: Trip }[] = [
  { title: '台南 3 天 2 夜', note: '高鐵、夜市開市日、牛肉湯早餐', trip: tainan as unknown as Trip },
  { title: '沖繩 4 天 3 夜', note: '航班待選、入境準備、日圓換算', trip: okinawa as unknown as Trip },
];
