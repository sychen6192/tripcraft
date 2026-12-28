// 引擎來自 travel-plan-tw 這個 skill，原檔收在 skill/，不改寫；要更新跑 npm run sync:skill。
// 它們是 CommonJS：Node 原生吃得下；瀏覽器端由 vite.config.ts 的 cjsEngine 轉成 ESM。
import render from '../skill/assets/render.js';
import validate from '../skill/assets/validate.js';
import build from '../skill/assets/build.js';
import ics from '../skill/assets/ics.js';
import type { Trip } from './trip.ts';

type Point = { lat: number; lng: number; name?: string; time?: string };
export const engine = {
  renderBody: render.renderBody as (t: Trip) => string,
  renderRouteSvg: render.renderRouteSvg as (p: Point[]) => string,
  validateTrip: validate.validateTrip as (t: Trip) => { errors: string[]; warnings: string[] },
  extractTripData: validate.extractTripData as (html: string) => unknown,
  buildHTML: build.buildHTML as (template: string, t: Trip, mapJs: string, theme?: string) => string,
  pickTheme: build.pickTheme as (title?: string) => string,
  THEMES: build.THEMES as string[],
  buildICS: ics.buildICS as (t: Trip) => string | null,
};
