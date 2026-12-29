// 行程頁的樣子（look.css）怎麼套上去。app 裡、分享頁、匯出檔都從這裡拿同一份。
/** iOS 17.4 以前（iPhone X、8 都停在 16）看不懂 light-dark()，用到它的顏色會整個不見。把那些宣告挑出來，補一份只有淺色的。外殼的 styles.css 由 Vite 打包時處理，不用經過這裡 */
export function withFallback(css: string): string {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(([, sel, body]) => {
    const own = body.split(';').filter(d => /light-dark\(|color-scheme:\s*light dark/.test(d)).map(d => d.trim().replace(/light-dark\(\s*([^,()]+),[^()]+\)/g, '$1').replace('light dark', 'light'));
    return own.length ? [`${sel.trim()} { ${own.join('; ')}; }`] : [];
  });
  return `${css}\n@supports not (color: light-dark(#fff, #000)) { @media screen {\n${rules.join('\n')}\n} }\n`;
}
/** 接在 skill 樣板自己的樣式後面 */
export function dress(template: string, look: string): string {
  if (!template.includes('</style>\n</head>')) throw new Error('skill 的樣板改了，look.ts 要跟著改：找不到樣式的結尾');
  return template.replace('</style>\n</head>', () => `</style>\n<style>\n${withFallback(look)}</style>\n</head>`);
}
