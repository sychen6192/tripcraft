// 讀到一半，手機轉橫、視窗拉寬：正在讀的那一塊要還在原來的地方。
// Chrome 自己會守住一些，iPhone 的 Safari 不會；行程頁那種欄數會變、上面多一張地圖的，兩邊都守不住，會跳到一千多點以外。

/** 捲動區上緣往下這麼多，算是正在讀的地方 */
export const LINE = 72;

/** 回一個函式：捲動、重畫、大小變了都叫它。它記住正在讀哪一塊，發現寬度變了就捲回那一塊。
    看得到上緣的，上緣放回原來的高度；上緣已經捲過去了，就照讀到幾成對。root 是從哪裡往下找，skip 是不算的 */
export function keeper(box: HTMLElement, root: () => Element, skip = ':not(*)'): () => void {
  let was: { el: Element; wide: number; /** 還在最上面 */ first: boolean; y: number; part: number } | null = null;
  return () => {
    const wide = box.clientWidth, top = box.getBoundingClientRect().top; if (!box.clientHeight) return; // 藏著的時候量不到
    if (was?.el.isConnected && was.wide !== wide) {
      const r = was.el.getBoundingClientRect(); was.wide = wide; if (was.first) box.scrollTop = 0; else if (r.height) box.scrollTop += r.top - top - (was.y < 0 ? LINE - was.part * r.height : Math.min(was.y, box.clientHeight / 3)); return;
    }
    let el = root(); for (let n: Element | undefined; !el.matches('li') && (n = [...el.children].find(x => !x.matches(skip) && x.getBoundingClientRect().bottom > top + LINE)); ) el = n;
    const r = el.getBoundingClientRect(); was = { el, wide, first: box.scrollTop < 1, y: r.top - top, part: (LINE - r.top + top) / r.height };
  };
}
