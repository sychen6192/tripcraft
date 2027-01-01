// 引擎來自 travel-plan-tw 這個 skill，原檔收在 skill/，不改寫；要更新跑 npm run sync:skill。
// 它們是 CommonJS：Node 原生吃得下；瀏覽器端由 vite.config.ts 的 cjsEngine 轉成 ESM。
import build from '../skill/assets/build.js';
import icons from '../skill/assets/icons.js';
import ics from '../skill/assets/ics.js';
import map from '../skill/assets/map.js';
import parse from '../skill/assets/parse.js';
import render from '../skill/assets/render.js';
import schema from '../skill/assets/schema.js';
import validate from '../skill/assets/validate.js';
import { bare } from './brief.ts';
import type { Trip } from './trip.ts';

/** 欄位表的寫法見 skill/assets/schema.js：s 字串、n 數字、b 布林、d 日期、u 網址、l 字串或字串陣列，結尾 ! 是必填 */
export type Spec = string | [Spec] | { [key: string]: Spec };
/** day 從 1 起算、slot 是當天第幾個（從 0）、n 是全程編號 */
export interface Point { lat: number; lng: number; name: string; time: string; day: number; slot: number; n: number; mode: string; query: string }

/** Leaflet 的圖層。每一站的 alt 是「號碼. 名稱」 */
export interface Layer { options?: { alt?: string }; openPopup?(): void; isPopupOpen?(): boolean; setZIndexOffset?(n: number): void; getElement?(): HTMLElement | undefined; getPopup?(): { update(): void } | undefined }
/** 畫好的地圖 */
export interface TravelMap { map: { remove(): void; eachLayer(f: (l: Layer) => void): void; on(name: string, f: (e: { originalEvent: MouseEvent }) => void): void; dragging: { enable(): void; disable(): void }; getSize(): { x: number; y: number }; invalidateSize(o: { pan: boolean }): void }; /** 只看第幾天，0 是全部 */ showDay(d: number): void }

export const engine = {
  /** 行程頁的內文，加上它用到的圖示。型別不對的欄位不畫 */
  pageBody: (t: Trip): string => { const html = render.renderBody(schema.checkShape(t).clean); return icons.sprite(html) + html; },
  /** 整頁的單檔 HTML。script 是 map.js 接 page.js。資料會整份寫進檔案裡，這趟的條件不能跟著出去 */
  buildHTML: (template: string, t: Trip, script: string, version = ''): string => build.buildHTML(template, bare(t), script, undefined, version),
  buildICS: ics.buildICS as (t: Trip) => string | null,
  pickTheme: build.pickTheme as (title?: string) => string,
  THEMES: build.THEMES as string[],

  validateTrip: (t: Trip, o?: { today?: string }): { errors: string[]; warnings: string[] } => validate.validateTrip(bare(t), o),
  extractTripData: validate.extractTripData as (html: string) => unknown,
  TRIP: schema.TRIP as { [key: string]: Spec },
  /** 拼錯的欄位名猜得出來就回正確的，猜不出來回 null */
  suggest: schema.suggest as (key: string, known: string[]) => string | null,

  isISODate: parse.isISODate as (s: unknown) => s is string,
  addDays: parse.addDays as (iso: string, n: number) => string,
  /** 從 a 到 b 幾天 */
  daysBetween: parse.daysBetween as (a: string, b: string) => number,
  parseStart: parse.parseStart as (time: unknown) => number | null,
  /** 起訖都有寫才有值，分鐘 */
  parseTimeRanges: parse.parseTimeRanges as (time: unknown) => [number, number][],
  /** 只寫了開始的，當作一個小時 */
  parseRange: parse.parseRange as (time: unknown) => [number, number] | null,
  /** 「早餐」「午餐」大概是幾點到幾點；看不出來是 null */
  mealWindow: parse.mealWindow as (meal: unknown) => [number, number] | null,
  /** 一天裡每一站的起訖。過了半夜的接著往上加，凌晨一點是 1500 */
  dayRanges: parse.dayRanges as (slots: { time?: string }[]) => ([number, number] | null)[],
  parseDurationMinutes: parse.parseDurationMinutes as (s: unknown, /** 「1–2 小時」看比較久的那一頭 */ longest?: boolean) => number | null,
  /** 星期幾，週日是 0 */
  weekdayIndex: parse.weekdayIndex as (iso: string) => number | null,
  /** 「週一休」這種字裡，哪幾天休、只開哪幾天、只提到哪幾天；看不出來是 null */
  parseWeekdaySpec: parse.parseWeekdaySpec as (s: unknown) => { closed?: number[]; open?: number[]; listed?: number[]; holidayException?: boolean } | null,
  /** 那個星期幾開幾點到幾點 */
  hoursOn: parse.hoursOn as (s: unknown, weekday: number) => [number, number][],
  /** 有沒有交代哪幾天開 */
  saysWhichDays: parse.saysWhichDays as (s: unknown) => boolean,

  /** 「步行」「計程車」這些字是哪一種；看不出來是空字串 */
  travelModeOf: map.travelModeOf as (mode: unknown) => '' | 'walking' | 'driving' | 'bicycling' | 'transit',
  collectPoints: map.collectPoints as (t: Trip) => Point[],
  /** 從現在的位置導航過去，手機有裝地圖就開地圖 */
  navLink: map.buildNavLink as (lat: number, lng: number, name: string) => string,
  /** 整串點都在同一個時區才推得出來，不然是空字串 */
  inferTimezone: map.inferTimezone as (p: { lat: number; lng: number }[]) => string,
  pickBaseLayers: map.pickBaseLayers as (p: Point[]) => object[],
  initTravelMap: map.initTravelMap as (el: HTMLElement, p: Point[], o: object) => TravelMap,
};
