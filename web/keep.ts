// 讀到一半，手機轉橫、視窗拉寬：正在讀的那一塊要還在原來的地方。
// Chrome 自己會守住一些，iPhone 的 Safari 不會；行程頁那種欄數會變、上面多一張地圖的，兩邊都守不住，會跳到一千多點以外。

/** 捲動區上緣往下這麼多，算是正在讀的地方 */
export const LINE = 72;

/** 回一個函式：捲動、重畫、大小變了都叫它。它記住正在讀哪一塊，發現寬度變了就捲回那一塊。
    看得到上緣的，上緣放回原來的高度；上緣已經捲過去了，就照讀到幾成對；讀到最底下的還在最底下。root 是從哪裡往下找，skip 是不算的。
    分成兩欄的時候，同一個高度左右各有一塊，光看位置分不出他在讀哪邊：轉過來之後人沒有動，就還是原來那塊；動了，從原來那塊找起。
    fresh 是內容剛換過：上面多了、少了幾行，就跟著挪，他在讀的那一行不動 */
export function keeper(box: HTMLElement, root: () => Element, skip = ':not(*)'): (fresh?: boolean) => void {
  let was: { el: Element; wide: number; /** 還在最上面；已經到底了 */ first: boolean; last: boolean; y: number; part: number; /** 離內容最上面多遠。跟捲到哪沒有關係，手指還在動也比得出來 */ deep: number; /** 剛才是這裡自己捲的，捲到哪 */ put?: number } | null = null;
  return fresh => {
    const wide = box.clientWidth, top = box.getBoundingClientRect().top; if (!box.clientHeight) return; // 藏著的時候量不到
    if (fresh) { if (!was?.el.isConnected || was.wide !== wide || was.first) return; const deep = was.el.getBoundingClientRect().top - top + box.scrollTop, more = deep - was.deep; if (Math.abs(more) >= 1) { was.deep = deep; box.scrollTop += more; } return; }
    if (was?.el.isConnected && was.wide !== wide) {
      const r = was.el.getBoundingClientRect(); was.wide = wide; was.deep = r.top - top + box.scrollTop; if (was.first) box.scrollTop = 0; else if (was.last) box.scrollTop = box.scrollHeight; else if (r.height) box.scrollTop += r.top - top - (was.y < 0 ? LINE - was.part * r.height : Math.min(was.y, box.clientHeight / 3)); was.put = box.scrollTop; return;
    }
    const all = root(), on = (n: Element) => { const r = n.getBoundingClientRect(); return r.top <= top + LINE && r.bottom > top + LINE; }; let el = was && all.contains(was.el) ? was.el : all; if (was?.put !== undefined && el === was.el && Math.abs(was.put - box.scrollTop) < 2) return;
    while (el !== all && !on(el)) el = el.parentElement!; // 剛才那一塊捲過去了，先看它外面那一塊
    for (let n: Element | undefined; !el.matches('li') && (n = [...el.children].find(x => !x.matches(skip) && x.getBoundingClientRect().bottom > top + LINE)); ) el = n;
    const r = el.getBoundingClientRect(); was = { el, wide, first: box.scrollTop < 1, last: box.scrollTop + box.clientHeight > box.scrollHeight - 2, y: r.top - top, part: (LINE - r.top + top) / r.height, deep: r.top - top + box.scrollTop };
  };
}
