// 兩種部署的差別集中在這裡和 transport.ts
import type { Collection } from './claude.d.ts';

/** 能不能存檔到裝置。自架版用瀏覽器下載；artifact 要透過 Claude 的下載能力，沒有就藏起按鈕 */
const downloads = __ARTIFACT__ ? window.claude?.use('downloads').catch(() => null) ?? Promise.resolve(null) : null;
export const canSave: Promise<boolean> = downloads ? downloads.then(d => !!d) : Promise.resolve(true);

export async function saveFile(filename: string, data: string): Promise<string> {
  if (!downloads) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: { ics: 'text/calendar', csv: 'text/csv' }[filename.split('.').pop()!] ?? 'text/html' }));
    a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); return '已下載';
  }
  try { await (await downloads)!.save({ filename, data }); return '已存檔'; }
  catch (e: any) { return e?.code === 'declined' ? '' : e?.code === 'host_unavailable' ? '這個 App 不能存檔，用瀏覽器打開再試' : '沒有存成功，等一下再試'; }
}

/** 使用者自己的雲端空間；只有 artifact 而且有登入才有，其他情況回 null，資料就留在瀏覽器 */
export async function openCloud(): Promise<Collection | null> {
  if (!__ARTIFACT__ || !window.claude) return null;
  const [db, user] = await Promise.all([window.claude.use('db').catch(() => null), window.claude.use('user').catch(() => null)]);
  const uid = db && user ? await user.id().catch(() => null) : null;
  return uid ? db!.collection('data/users/' + uid) : null;
}
