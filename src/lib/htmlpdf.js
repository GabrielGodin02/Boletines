// HTML -> PDF vectorial en el navegador (sin servidor y sin capturas de pantalla).
// Se dibuja la plantilla en un marco oculto, se lee dónde quedó cada palabra, fondo, borde e imagen
// y se pintan igual en el PDF (texto real, seleccionable). Sirve para plantillas HTML propias.
import { mapFont } from './design';

const PT = 0.75; // px -> pt
const FAMILY = { sans: 'helvetica', serif: 'times', mono: 'courier' };

function parseColor(c) {
  const m = /rgba?\(([^)]+)\)/.exec(c || '');
  if (!m) return null;
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  const a = p.length > 3 ? p[3] : 1;
  if (a === 0) return null;
  // transparencia parcial: se mezcla con blanco
  return [0, 1, 2].map((i) => Math.round(p[i] * a + 255 * (1 - a)));
}
const px = (v) => parseFloat(v) || 0;

async function loadFrame(html, widthPx) {
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-same-origin'); // sin scripts
  f.style.cssText = `position:fixed;left:-99999px;top:0;width:${widthPx}px;height:10px;border:0;visibility:hidden`;
  document.body.appendChild(f);
  await new Promise((res) => { f.onload = res; f.srcdoc = html; });
  const d = f.contentDocument;
  await Promise.all(Array.from(d.images).map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
  if (d.fonts && d.fonts.ready) await d.fonts.ready;
  f.style.height = d.documentElement.scrollHeight + 'px';
  return f;
}

function imageBitmap(img, r, cs) {
  // Pinta la imagen respetando object-fit y bordes redondeados; devuelve PNG
  const bx = px(cs.borderLeftWidth) + px(cs.paddingLeft);
  const by = px(cs.borderTopWidth) + px(cs.paddingTop);
  const w = Math.max(1, r.width - bx - px(cs.borderRightWidth) - px(cs.paddingRight));
  const h = Math.max(1, r.height - by - px(cs.borderBottomWidth) - px(cs.paddingBottom));
  const k = Math.min(3, 700 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k)); const ch = Math.max(1, Math.round(h * k));
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  const rad = cs.borderTopLeftRadius || '0';
  const radius = rad.includes('%') ? (parseFloat(rad) / 100) * Math.min(cw, ch) : px(rad) * k;
  if (radius > 0) {
    g.beginPath();
    const rr = Math.min(radius, cw / 2, ch / 2);
    g.moveTo(rr, 0); g.arcTo(cw, 0, cw, ch, rr); g.arcTo(cw, ch, 0, ch, rr); g.arcTo(0, ch, 0, 0, rr); g.arcTo(0, 0, cw, 0, rr);
    g.closePath(); g.clip();
  }
  const iw = img.naturalWidth || w; const ih = img.naturalHeight || h;
  const fitMode = cs.objectFit || 'fill';
  let dw = cw, dh = ch, dx = 0, dy = 0;
  if (fitMode === 'contain' || fitMode === 'scale-down') { const s = Math.min(cw / iw, ch / ih); dw = iw * s; dh = ih * s; dx = (cw - dw) / 2; dy = (ch - dh) / 2; }
  else if (fitMode === 'cover') { const s = Math.max(cw / iw, ch / ih); dw = iw * s; dh = ih * s; dx = (cw - dw) / 2; dy = (ch - dh) / 2; }
  try { g.drawImage(img, dx, dy, dw, dh); } catch (e) { return null; }
  return { url: c.toDataURL('image/png'), x: bx, y: by, w, h };
}

function collect(frame) {
  const d = frame.contentDocument;
  const win = d.defaultView;
  const items = [];
  const atoms = [];
  const range = d.createRange();

  const addText = (node) => {
    const text = node.nodeValue;
    if (!text || !text.trim()) return;
    const par = node.parentElement;
    const cs = win.getComputedStyle(par);
    if (cs.visibility === 'hidden') return;
    const color = parseColor(cs.color) || [21, 21, 21];
    const size = px(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 600 || cs.fontWeight === 'bold';
    const style = (bold ? 'bold' : '') + (cs.fontStyle === 'italic' || cs.fontStyle === 'oblique' ? 'italic' : '') || 'normal';
    const fam = FAMILY[mapFont(cs.fontFamily.split(',')[0].replace(/["']/g, ''))];
    const up = cs.textTransform === 'uppercase';
    const low = cs.textTransform === 'lowercase';
    const under = /underline/.test(cs.textDecorationLine || '');
    const push = (str, r) => {
      if (!r.width && !r.height) return;
      const t = up ? str.toUpperCase() : low ? str.toLowerCase() : str;
      items.push({ k: 'text', t, x: r.left, top: r.top, bottom: r.bottom, w: r.width, h: r.height, color, size, style, fam, under });
      atoms.push({ top: r.top, bottom: r.bottom });
    };
    const re = /\S+/g;
    let m;
    while ((m = re.exec(text))) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const rects = Array.from(range.getClientRects());
      if (rects.length <= 1) { if (rects[0]) push(m[0], rects[0]); continue; }
      // palabra partida en varias líneas: letra por letra
      for (let i = 0; i < m[0].length; i++) {
        range.setStart(node, m.index + i);
        range.setEnd(node, m.index + i + 1);
        const r1 = range.getClientRects()[0];
        if (r1) push(m[0][i], r1);
      }
    }
  };

  const walk = (el) => {
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const tag = el.tagName;
    if (['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK'].includes(tag)) return;
    const r = el.getBoundingClientRect();
    if ((r.width > 0 || r.height > 0) && tag !== 'HTML') {
      if (tag === 'TR' || cs.breakInside === 'avoid' || cs.pageBreakInside === 'avoid') atoms.push({ top: r.top, bottom: r.bottom });
      const bg = parseColor(cs.backgroundColor);
      const rad = px(cs.borderTopLeftRadius);
      if (bg && tag !== 'BODY') items.push({ k: 'rect', x: r.left, y: r.top, w: r.width, h: r.height, fill: bg, r: rad });
      const sides = [['Top', 'top'], ['Right', 'right'], ['Bottom', 'bottom'], ['Left', 'left']];
      sides.forEach(([S, s]) => {
        const bw = px(cs['border' + S + 'Width']);
        const bc = parseColor(cs['border' + S + 'Color']);
        if (bw > 0 && cs['border' + S + 'Style'] !== 'none' && bc) items.push({ k: 'border', side: s, x: r.left, y: r.top, w: r.width, h: r.height, bw, color: bc });
      });
      if (tag === 'IMG') {
        const bm = imageBitmap(el, r, cs);
        if (bm) { items.push({ k: 'img', x: r.left + bm.x, y: r.top + bm.y, w: bm.w, h: bm.h, url: bm.url }); atoms.push({ top: r.top, bottom: r.bottom }); }
        return;
      }
      if (tag === 'LI' && cs.display === 'list-item' && cs.listStyleType !== 'none') {
        const color = parseColor(cs.color) || [21, 21, 21];
        const lh = px(cs.lineHeight) || px(cs.fontSize) * 1.2;
        items.push({ k: 'bullet', x: r.left - px(cs.fontSize) * 0.7, y: r.top + px(cs.paddingTop) + lh / 2, rad: px(cs.fontSize) * 0.14, color });
      }
    }
    Array.from(el.childNodes).forEach((n) => {
      if (n.nodeType === 1) walk(n);
      else if (n.nodeType === 3) addText(n);
    });
  };
  walk(d.documentElement);
  return { items, atoms, height: d.documentElement.scrollHeight };
}

function pageStarts(total, pageH, atoms) {
  const out = [0];
  let start = 0;
  while (start + pageH < total - 0.5) {
    let b = start + pageH;
    for (let it = 0; it < 60; it++) {
      let moved = false;
      for (const a of atoms) if (a.top < b - 0.5 && a.bottom > b + 0.5 && a.top > start + 1) { b = a.top; moved = true; }
      if (!moved) break;
    }
    if (b <= start + 1) b = start + pageH;
    out.push(b);
    start = b;
  }
  return out;
}

function draw(doc, col, startPx, endPx, mx, my) {
  const Y = (y) => (y - startPx) * PT + my;
  const X = (x) => x * PT + mx;
  const clampY = (y0, y1) => [Math.max(y0, startPx), Math.min(y1, endPx)];
  col.items.forEach((it) => {
    if (it.k === 'rect') {
      const [a, b] = clampY(it.y, it.y + it.h);
      if (b <= a) return;
      doc.setFillColor(...it.fill);
      if (it.r > 0.5 && a === it.y && b === it.y + it.h) doc.roundedRect(X(it.x), Y(a), it.w * PT, (b - a) * PT, it.r * PT, it.r * PT, 'F');
      else doc.rect(X(it.x), Y(a), it.w * PT, (b - a) * PT, 'F');
    } else if (it.k === 'border') {
      doc.setFillColor(...it.color);
      if (it.side === 'top') { if (it.y >= startPx && it.y < endPx) doc.rect(X(it.x), Y(it.y), it.w * PT, it.bw * PT, 'F'); }
      else if (it.side === 'bottom') { const y = it.y + it.h - it.bw; if (y >= startPx && y < endPx) doc.rect(X(it.x), Y(y), it.w * PT, it.bw * PT, 'F'); }
      else {
        const [a, b] = clampY(it.y, it.y + it.h);
        if (b <= a) return;
        const x = it.side === 'left' ? it.x : it.x + it.w - it.bw;
        doc.rect(X(x), Y(a), it.bw * PT, (b - a) * PT, 'F');
      }
    } else if (it.k === 'img') {
      if (it.y + it.h / 2 < startPx || it.y + it.h / 2 >= endPx) return;
      doc.addImage(it.url, 'PNG', X(it.x), Y(it.y), it.w * PT, it.h * PT, undefined, 'FAST');
    } else if (it.k === 'bullet') {
      if (it.y < startPx || it.y >= endPx) return;
      doc.setFillColor(...it.color);
      doc.circle(X(it.x), Y(it.y), Math.max(0.8, it.rad * PT), 'F');
    } else if (it.k === 'text') {
      const mid = (it.top + it.bottom) / 2;
      if (mid < startPx || mid >= endPx) return;
      doc.setFont(it.fam, it.style);
      doc.setFontSize(it.size * PT);
      doc.setTextColor(...it.color);
      const base = Y(it.top + it.h * 0.79);
      const want = it.w * PT;
      const have = doc.getTextWidth(it.t);
      let cs = 0;
      if (it.t.length > 1 && have > 0) cs = Math.max(-0.6, Math.min(0.6, (want - have) / it.t.length));
      doc.text(it.t, X(it.x), base, cs ? { charSpace: cs } : undefined);
      if (it.under) { doc.setDrawColor(...it.color); doc.setLineWidth(0.5); doc.line(X(it.x), base + 1.4, X(it.x) + want, base + 1.4); }
    }
  });
}

// htmls: un documento HTML por estudiante. pageDef: tamaño de hoja del diseño. Devuelve un Blob PDF.
export async function htmlToPdfBlob(htmls, pageDef, title) {
  const { jsPDF } = await import('jspdf');
  const [pw, ph] = pageDef.pt;
  const M = 34; // 1,2 cm
  const contentW = (pw - 2 * M) / PT;
  const pageHpx = (ph - 2 * M) / PT;
  const doc = new jsPDF({ unit: 'pt', format: [pw, ph], orientation: pw > ph ? 'l' : 'p', compress: true });
  doc.setProperties({ title });
  let first = true;
  for (const html of htmls) {
    const inject = '<style>html,body{margin:0!important;padding:0!important;max-width:none!important;background:#fff!important}</style>';
    const src = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, inject + '</head>') : inject + html;
    const frame = await loadFrame(src, contentW);
    try {
      const col = collect(frame);
      const starts = pageStarts(col.height, pageHpx, col.atoms);
      starts.forEach((s, i) => {
        if (!first) doc.addPage([pw, ph], pw > ph ? 'l' : 'p');
        first = false;
        draw(doc, col, s, i + 1 < starts.length ? starts[i + 1] : col.height + 1, M, M);
      });
    } finally { frame.remove(); }
  }
  return doc.output('blob');
}
