import { engine } from '../shared/engine.ts';
import { dress } from '../shared/look.ts';
import type { Trip } from '../shared/trip.ts';
import { look, script, skillVersion, template } from './files.ts';

const page = dress(template, look);

export const fileName = (t: Trip) => (t.title || '旅遊行程').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || '旅遊行程';
/** skill 的成品，換上這邊的樣子：單檔、互動地圖、文字離線可讀 */
export const tripPage = (t: Trip) => engine.buildHTML(page, t, script, skillVersion);
