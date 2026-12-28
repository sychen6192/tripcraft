// artifact 執行環境（window.claude）裡這個 app 用到的部分
import 'react';
type Snap = { docs: { data(): any }[]; metadata: { fromCache: boolean } };
export interface Sample {
  (input: { role: 'user' | 'assistant'; content: string }[], o?: { cache?: false; signal?: AbortSignal; webSearch?: boolean; onText?: (u: { text: string }) => void }): Promise<{ text: string; truncated: boolean; sources?: { url: string; title: string }[] }>;
  limits(): Promise<{ webSearch?: unknown }>;
}
export interface Collection { get(): Promise<Snap>; doc(id: string): { set(d: object): Promise<void>; delete(): Promise<void> } }
declare global {
  interface Window {
    claude?: {
      use(n: 'sample'): Promise<Sample | null>; use(n: 'db'): Promise<{ collection(p: string): Collection } | null>;
      use(n: 'user'): Promise<{ id(): Promise<string | null> } | null>; use(n: 'downloads'): Promise<{ save(o: { filename: string; data: string }): Promise<unknown> } | null>;
      hot?: { snapshot?(f: () => unknown): void; ready?(f: (d: any) => void): void; data?: any };
    };
  }
}
declare module 'react' { namespace JSX { interface IntrinsicElements { 'claude-people': object; 'claude-comment': object; 'claude-share': object } } }
