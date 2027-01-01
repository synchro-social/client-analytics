'use strict';
/* Measures a phone screen as someone with weak eyes and unsteady hands meets it: can each word be read against what is
   really behind it, is each thing that is pressed big enough and apart, does it have a name, and does nothing move when
   they asked for stillness. Used by test/phone-client-next-browser.js ("eyes"). */
const zlib = require('zlib');

// A plain white picture: the worst that can lie behind white words.
function whitePng(w = 270, h = 480) {
  const crc = buf => { let c = ~0; for (const b of buf) { c ^= b; for (let i = 0; i < 8; i++) c = c >>> 1 ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4), end = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); end.writeUInt32BE(crc(body)); return Buffer.concat([len, body, end]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const rows = Buffer.alloc((w * 3 + 1) * h, 255); for (let y = 0; y < h; y++) rows[y * (w * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// Every word on show (and each picture-only button's drawing): where it is, and its colour.
function collect() {
  const out = [], seen = new Set();
  const shown = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[inert], .sr-only, :disabled');
  const top = (el, r) => { const h = document.elementsFromPoint(Math.min(innerWidth - 1, Math.max(0, r.x + r.w / 2)), Math.min(innerHeight - 1, Math.max(0, r.y + r.h / 2))).find(n => n.id !== 'svpRim'); return !!h && (h === el || el.contains(h) || h.contains(el)); };
  const clip = b => { const x = Math.max(0, b.left), y = Math.max(0, b.top), w = Math.min(innerWidth, b.right) - x, h = Math.min(innerHeight, b.bottom) - y; return w > 2 && h > 5 ? { x, y, w, h } : null; };
  const alpha = el => { let a = 1; for (let n = el; n; n = n.parentElement) a *= +getComputedStyle(n).opacity; return a; };
  const add = (el, what, boxes, colour, least) => {
    const rects = boxes.map(clip).filter(r => r && top(el, r));
    if (rects.length) out.push({ what, rects, colour, alpha: alpha(el), least, who: el.tagName.toLowerCase() + '.' + (el.getAttribute('class') || el.parentElement?.getAttribute('class') || '') });
  };
  const size = el => { const s = getComputedStyle(el), px = parseFloat(s.fontSize); return px >= 24 || px >= 18.66 && +s.fontWeight >= 700 ? 3 : 4.5; };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const el = n.parentElement, words = n.textContent.trim();
    if (!words || !el || el.closest('script, style, textarea, option') || !shown(el)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    add(el, words.slice(0, 40), [...range.getClientRects()], getComputedStyle(el).color, size(el));
  }
  for (const el of document.querySelectorAll('textarea, input:not([type=hidden], [type=file], [type=checkbox], [type=radio], [type=range])')) {
    if (!shown(el)) continue;
    const s = getComputedStyle(el), r = el.getBoundingClientRect(), left = r.left + parseFloat(s.paddingLeft), top_ = r.top + parseFloat(s.paddingTop), line = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.3;
    const words = el.value || el.placeholder;
    if (!words) continue;
    const box = { left, top: top_, right: Math.min(r.right - parseFloat(s.paddingRight), left + words.length * parseFloat(s.fontSize) * .45), bottom: top_ + line };
    add(el, (el.value ? 'typed: ' : 'hint: ') + words.slice(0, 30), [box], el.value ? s.color : getComputedStyle(el, '::placeholder').color, size(el));
  }
  for (const b of document.querySelectorAll('button, a[href], [role=button]')) {
    const svg = b.querySelector('svg');
    if (!svg || b.textContent.trim() || !shown(svg)) continue;
    add(b, 'drawing: ' + (b.getAttribute('aria-label') || b.getAttribute('data-r') || ''), [svg.getBoundingClientRect()], getComputedStyle(svg).color, 3);
  }
  return out;
}

// The words are taken off the screen, it is photographed, and each word's colour is set against what stood behind it.
async function contrast(page) {
  const items = await page.evaluate(collect);
  const take = async colour => {
    const style = await page.addStyleTag({ content: `*, *::before, *::after { color: ${colour} !important; -webkit-text-fill-color: ${colour} !important; caret-color: transparent !important; transition: none !important; } ::placeholder { color: ${colour} !important; } svg { opacity: ${colour === 'transparent' ? 0 : 1} !important; }` });
    const shot = await page.screenshot({ scale: 'css', animations: 'disabled' });
    await style.evaluate(n => n.remove());
    return 'data:image/png;base64,' + shot.toString('base64');
  };
  // Bare, then all letters black, then all white: the dots that differ between the last two are where the letters are.
  const shots = [await take('transparent'), await take('#000'), await take('#fff')];
  return page.evaluate(async ({ items, shots }) => {
    const [x, black, white] = await Promise.all(shots.map(async src => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return g;
    }));
    const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgba = colour => { dot.clearRect(0, 0, 1, 1); dot.fillStyle = colour; dot.fillRect(0, 0, 1, 1); const d = dot.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = p => p.reduce((s, v, i) => { v /= 255; return s + (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i]; }, 0);
    const out = [];
    for (const it of items) {
      const [r, g, b, a] = rgba(it.colour), alpha = a * it.alpha, ink = [], all = [];
      for (const q of it.rects) {
        const at = s => s.getImageData(Math.floor(q.x), Math.floor(q.y), Math.max(1, Math.floor(q.w)), Math.max(1, Math.floor(q.h)));
        const d = at(x), k0 = at(black), w0 = at(white);
        for (let py = 0; py < d.height; py++) for (let px = 0; px < d.width; px++) {
          const i = (py * d.width + px) * 4, bg = [d.data[i], d.data[i + 1], d.data[i + 2]], fg = [r, g, b].map((v, k) => v * alpha + bg[k] * (1 - alpha));
          const u = lum(fg), v = lum(bg), ratio = (Math.max(u, v) + .05) / (Math.min(u, v) + .05);
          all.push({ ratio, bg });
          if (Math.abs(k0.data[i] - w0.data[i]) + Math.abs(k0.data[i + 1] - w0.data[i + 1]) + Math.abs(k0.data[i + 2] - w0.data[i + 2]) > 60) ink.push({ ratio, bg });
        }
      }
      const seen = ink.length > 12 ? ink : all, ratios = seen.map(p => p.ratio), behind = seen.map(p => p.bg);
      if (!ratios.length) continue;
      const order = ratios.map((v, i) => i).sort((m, n) => ratios[m] - ratios[n]), at = order[Math.floor(order.length * .1)];      // a tenth of the ground may be worse: a line or an edge that crosses the box
      if (ratios[at] < it.least - .05) out.push({ what: it.what, who: it.who, ratio: +ratios[at].toFixed(2), least: it.least, colour: it.colour, alpha: +alpha.toFixed(2), on: 'rgb(' + behind[at].join(',') + ')' });
    }
    return out;
  }, { items, shots });
}

/* What can be pressed and is on top: 44 by 44 (a finger that lands 21px from its middle still presses it), two small ones
   never closer than 8px, and every one with a name to be read out. */
function targets() {
  const small = [], close = [], unnamed = [];
  const all = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), textarea, select, summary, [role=button], [role=tab], [data-r], [data-a], [data-c]')];
  const named = el => el.tagName.toLowerCase() + '.' + (el.getAttribute('class') || '') + ['data-r', 'data-a', 'data-c'].map(k => el.hasAttribute(k) ? `[${k}=${el.getAttribute(k)}]` : '').join('') + ' "' + (el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30)) + '"';
  // The clear strip at the left edge (450) passes a touch on to what is under it.
  const cut = (el, r) => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const s = getComputedStyle(n); if (!/(auto|scroll)/.test(s.overflowX + s.overflowY)) continue; const b = n.getBoundingClientRect(); if (n.scrollHeight > n.clientHeight + 1 && (r.top < b.top - 1 || r.bottom > b.bottom + 1) || n.scrollWidth > n.clientWidth + 1 && (r.left < b.left - 1 || r.right > b.right + 1)) return true; } return false; };
  const ours = (el, x, y) => { const h = document.elementsFromPoint(x, y).find(n => n.id !== 'svpRim'); return !!h && (h === el || el.contains(h) || h.closest('label')?.control === el); };
  const on = [];
  for (const el of all) {
    // The words under a picture open on a touch too, but "more" beside them is the button for that.
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('[inert], :disabled, .sr-only') || getComputedStyle(el).pointerEvents === 'none' || el.matches('[data-r=cap]:not(button)')) continue;
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (r.width < 2 || r.height < 2 || cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight || !ours(el, cx, cy)) continue;
    if (cut(el, r)) continue;      // partly scrolled out of its list: it is reached by scrolling
    if (all.some(x => x !== el && el.contains(x)) && !el.matches('button, a')) continue;      // a box that listens for the things in it
    // How far it answers from its middle, up, down and to each side (padding and overlays count).
    const reach = (ax, ay) => { let n = 0; while (n < 30 && ours(el, cx + ax * (n + 1), cy + ay * (n + 1))) n++; return n; };
    const l = reach(-1, 0), rt = reach(1, 0), u = reach(0, -1), d = reach(0, 1), wide = l + rt + 1, high = u + d + 1;
    on.push({ el, r: { left: Math.min(r.left, cx - l), right: Math.max(r.right, cx + rt), top: Math.min(r.top, cy - u), bottom: Math.max(r.bottom, cy + d) }, wide: Math.max(wide, r.width), high: Math.max(high, r.height) });
    if (wide < 43 || high < 43) small.push(`${named(el)} box ${Math.round(r.width)}x${Math.round(r.height)} answers ${wide}x${high}`);
    if (!(el.getAttribute('aria-label') || el.textContent.trim() || el.getAttribute('placeholder') || el.getAttribute('title') || el.labels?.[0]?.textContent.trim())) unnamed.push(named(el));
  }
  for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
    const a = on[i], b = on[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const dx = Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right), dy = Math.max(a.r.top, b.r.top) - Math.min(a.r.bottom, b.r.bottom);
    // Two that answer 44px or more may touch; a smaller one stands clear of its neighbour.
    const tight = dx < 0 && dy < 8 && Math.min(a.high, b.high) < 43 || dy < 0 && dx < 8 && Math.min(a.wide, b.wide) < 43;
    if (tight) close.push(`${named(a.el)} | ${named(b.el)} gap ${Math.round(Math.max(dx, dy))}`);
  }
  return { small, close, unnamed };
}

// Things moving on screen now (for a while, and by place or size). With stillness asked for there should be none.
function moving() {
  return document.getAnimations().filter(a => a.playState === 'running' && a.effect?.target && (+a.effect.getComputedTiming().duration || 0) > 100
    && a.effect.getKeyframes().some(k => ['transform', 'translate', 'scale', 'left', 'top', 'bottom', 'right', 'height', 'width'].some(p => p in k))
    && new Set(a.effect.getKeyframes().map(k => ['transform', 'translate', 'scale', 'left', 'top', 'bottom', 'right', 'height', 'width'].map(p => k[p] ?? '').join())).size > 1)
    .map(a => (a.effect.target.getAttribute('class') || a.effect.target.tagName) + ' ' + Math.round(+a.effect.getComputedTiming().duration) + 'ms');
}

/* Tab through the screen: wherever the keyboard lands is seen, and marked so that it can be told from the rest. */
async function focus(page, most = 30) {
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
  const bad = [], seen = new Set();
  for (let i = 0; i < most; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const look = () => [el, el.parentElement].flatMap(n => ['', '::before', '::after'].map(p => { const s = getComputedStyle(n, p || null); return [s.outlineStyle === 'none' ? '' : s.outlineWidth + s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor].join(); })).join('|');
      const name = el.tagName.toLowerCase() + '.' + (el.getAttribute('class') || '') + (el.dataset.r ? '[data-r=' + el.dataset.r + ']' : el.dataset.c ? '[data-c=' + el.dataset.c + ']' : '') + ' "' + (el.getAttribute('aria-label') || el.textContent.trim()).slice(0, 30) + '"';
      const s = getComputedStyle(el), ring = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1, r = el.getBoundingClientRect();
      const unseen = !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.matches('.sr-only, input[type=file], input[type=range]') || !!el.closest('[inert]') || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth;
      const on = look(); let marked = ring;
      if (!marked) { el.blur(); const off = look(); el.focus({ preventScroll: true, focusVisible: true }); marked = on !== off; }
      return { key: name + Math.round(r.left) + ',' + Math.round(r.top), name, marked: marked || el.matches('textarea, input:not([type=range], [type=checkbox], [type=radio])'), unseen };
    });
    if (!at) continue;
    if (seen.has(at.key)) break;
    seen.add(at.key);
    if (at.unseen) bad.push('lands on something not on show: ' + at.name);
    else if (!at.marked) bad.push('no mark: ' + at.name);
  }
  await plain.evaluate(n => n.remove());
  return bad;
}

/* What is cut off by the edge of the screen, or stands under the notch (side) or the home bar (floor). A list that scrolls may
   run on past an edge; what is in it is reached by scrolling. */
function edges([side, floor]) {
  const out = [];
  const scroller = el => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const s = getComputedStyle(n); if (/(auto|scroll)/.test(s.overflowX + s.overflowY) && (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1)) return n; } return null; };
  for (const el of document.querySelectorAll('#svp :is(button, a[href], textarea, input:not([type=hidden], [type=file]), h1, h2)')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('[inert], .sr-only')) continue;
    const r = el.getBoundingClientRect(), where = Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height);
    if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) continue;
    const name = el.tagName.toLowerCase() + ' "' + (el.getAttribute('aria-label') || el.textContent.trim()).slice(0, 25) + '" at ' + where;
    if (scroller(el)) continue;
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push('cut off: ' + name);
    else if (r.left < side - 1 || r.right > innerWidth - side + 1 || el.tagName === 'BUTTON' && r.bottom > innerHeight - floor + 1) out.push('under the notch or home bar: ' + name);
  }
  // The small message: whole on the screen, and on nothing that is pressed.
  for (const el of document.querySelectorAll('body > .sv-toast.show')) {
    const t = el.getBoundingClientRect(), words = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (t.left < -1 || t.top < -1 || t.right > innerWidth + 1 || t.bottom > innerHeight + 1) out.push('the message is off the screen: "' + words + '" at ' + Math.round(t.left) + ',' + Math.round(t.top));
  }
  return out;
}

module.exports = { edges: (page, side = 0, floor = 0) => page.evaluate(edges, [side, floor]), focus,  whitePng, contrast, targets: page => page.evaluate(targets), moving: page => page.evaluate(moving) };
