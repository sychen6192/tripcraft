// Node 內建的資料庫，不用另外裝。它會印一行「實驗性功能」，每次啟動都看到只會讓人擔心，所以在這裡擋掉。
const warn = process.emitWarning;
process.emitWarning = ((w: unknown, ...a: any[]) => { if (!/SQLite/.test(String(w))) (warn as any).call(process, w, ...a); }) as typeof warn;
export const { DatabaseSync, backup } = await import('node:sqlite');
process.emitWarning = warn;
