// Lee un archivo Word (.docx) y lo convierte en un modelo simple de bloques (párrafos, tablas, imágenes)
// para usarlo como plantilla de boletín. Los datos se escriben en el Word como marcadores {{estudiante}}.
import JSZip from 'jszip';

const MARK = 'docx:';
export const isDocx = (t) => Boolean(t && typeof t.html === 'string' && t.html.startsWith(MARK));
const cache = new Map();
export function readModel(t) {
  const h = t.html;
  if (!cache.has(h)) {
    try { cache.set(h, JSON.parse(h.slice(MARK.length))); } catch (e) { cache.set(h, { page: PAGE_DEFAULT, blocks: [] }); }
  }
  return cache.get(h);
}
// Copia del modelo sin las letras propias del Word (cuando el usuario elige una letra en Diseño)
const stripped = new WeakMap();
export function withoutFonts(model) {
  if (stripped.has(model)) return stripped.get(model);
  const cut = (blocks) => (blocks || []).map((b) => {
    if (b.t === 'p') return { ...b, runs: b.runs.map((r) => { if (!r.font) return r; const { font, ...rest } = r; return rest; }) };
    if (b.t === 'table') return { ...b, rows: b.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, blocks: cut(c.blocks) })) })) };
    return b;
  });
  const out = { ...model, font: '', blocks: cut(model.blocks), header: model.header && cut(model.header), footer: model.footer && cut(model.footer) };
  stripped.set(model, out);
  return out;
}
export const modelToHtmlField = (m) => MARK + JSON.stringify(m);

const PAGE_DEFAULT = { w: 612, h: 792, mt: 54, mr: 54, mb: 54, ml: 54 };
export const BLOCK_MARKERS = ['datos_estudiante', 'tabla_notas', 'escala', 'firmas', 'observacion_bloque'];

export const normKey = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/[\s-]+/g, '_');

// ---------- utilidades XML ----------
const lname = (n) => n.localName || n.nodeName.split(':').pop();
const kids = (el, name) => Array.from(el.childNodes).filter((n) => n.nodeType === 1 && (!name || lname(n) === name));
const kid = (el, name) => kids(el, name)[0] || null;
const attr = (el, name) => {
  if (!el) return null;
  for (const a of Array.from(el.attributes)) if (lname(a) === name) return a.value;
  return null;
};
const on = (el) => { if (!el) return false; const v = attr(el, 'val'); return !(v === '0' || v === 'false' || v === 'off'); };
const pt = (twips) => Math.round((Number(twips) / 20) * 10) / 10;
const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');

// ---------- estilos ----------
function parseRPr(rPr) {
  const o = {};
  if (!rPr) return o;
  const b = kid(rPr, 'b'); if (b) o.b = on(b);
  const i = kid(rPr, 'i'); if (i) o.i = on(i);
  const u = kid(rPr, 'u'); if (u) o.u = attr(u, 'val') !== 'none';
  const sz = kid(rPr, 'sz'); if (sz) o.sz = Number(attr(sz, 'val')) / 2;
  const c = kid(rPr, 'color'); if (c && attr(c, 'val') && attr(c, 'val') !== 'auto') o.color = '#' + attr(c, 'val');
  const f = kid(rPr, 'rFonts'); if (f) o.font = attr(f, 'ascii') || attr(f, 'hAnsi') || undefined;
  const caps = kid(rPr, 'caps'); if (caps) o.caps = on(caps);
  return o;
}
const JC = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' };
function parsePPr(pPr) {
  const o = {};
  if (!pPr) return o;
  const jc = kid(pPr, 'jc'); if (jc) o.align = JC[attr(jc, 'val')] || 'left';
  const sp = kid(pPr, 'spacing');
  if (sp) {
    if (attr(sp, 'after') != null) o.after = pt(attr(sp, 'after'));
    if (attr(sp, 'before') != null) o.before = pt(attr(sp, 'before'));
  }
  const ind = kid(pPr, 'ind'); if (ind && (attr(ind, 'left') || attr(ind, 'start'))) o.ind = pt(attr(ind, 'left') || attr(ind, 'start'));
  if (kid(pPr, 'numPr')) o.list = true;
  const rPr = kid(pPr, 'rPr'); if (rPr) o.mark = parseRPr(rPr);
  return o;
}
function parseStyles(doc) {
  const out = { defaults: { r: {}, p: {} }, map: {} };
  if (!doc) return out;
  const root = doc.documentElement;
  const dd = kid(root, 'docDefaults');
  if (dd) {
    const r = kid(kid(dd, 'rPrDefault') || dd, 'rPr'); out.defaults.r = parseRPr(r);
    const p = kid(kid(dd, 'pPrDefault') || dd, 'pPr'); out.defaults.p = parsePPr(p);
  }
  kids(root, 'style').forEach((s) => {
    const id = attr(s, 'styleId');
    const tpr = kid(s, 'tblPr');
    const sb = tpr && kid(tpr, 'tblBorders');
    const tb = Boolean(sb && kids(sb).some((b) => !['nil', 'none'].includes(attr(b, 'val'))));
    out.map[id] = { tb, basedOn: attr(kid(s, 'basedOn'), 'val'), r: parseRPr(kid(s, 'rPr')), p: parsePPr(kid(s, 'pPr')), def: attr(s, 'default') === '1' && attr(s, 'type') === 'paragraph' };
  });
  return out;
}
function styleChain(styles, id) {
  const chain = [];
  let cur = id; let guard = 0;
  while (cur && styles.map[cur] && guard++ < 10) { chain.unshift(styles.map[cur]); cur = styles.map[cur].basedOn; }
  return chain;
}

// ---------- imágenes ----------
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
async function loadMedia(zip, rels, max, quality) {
  const out = {};
  await Promise.all(Object.entries(rels).map(async ([id, target]) => {
    const ext = String(target).split('.').pop().toLowerCase();
    if (!MIME[ext]) return;
    const f = zip.file(('word/' + target).replace('word//', 'word/').replace('word/../', '')) || zip.file(String(target).replace(/^\//, ''));
    if (!f) return;
    try {
      const blob = new Blob([await f.async('uint8array')], { type: MIME[ext] });
      const url = URL.createObjectURL(blob);
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      out[id] = c.toDataURL('image/webp', quality);
    } catch (e) { /* imagen no compatible: se omite */ }
  }));
  return out;
}

function parseRels(txt) {
  const o = {};
  if (!txt) return o;
  kids(xml(txt).documentElement, 'Relationship').forEach((r) => { o[r.getAttribute('Id')] = r.getAttribute('Target'); });
  return o;
}

// ---------- cuerpo ----------
function makeCtx(styles, media) { return { styles, media }; }

function runFmt(base, rPr) { return { ...base, ...parseRPr(rPr) }; }
const fmtKey = (r) => [r.b ? 1 : 0, r.i ? 1 : 0, r.u ? 1 : 0, r.sz || '', r.color || '', r.font || '', r.caps ? 1 : 0].join('|');

function imgFrom(el, ctx) {
  const blip = el.getElementsByTagName('a:blip')[0];
  const rid = blip && (blip.getAttribute('r:embed') || blip.getAttribute('embed'));
  if (!rid || !ctx.media[rid]) return null;
  const ext = el.getElementsByTagName('wp:extent')[0];
  const w = ext ? Number(ext.getAttribute('cx')) / 12700 : 80;
  const h = ext ? Number(ext.getAttribute('cy')) / 12700 : 80;
  return { img: ctx.media[rid], w: Math.round(w), h: Math.round(h) };
}

function collectRuns(el, base, ctx, out) {
  kids(el).forEach((n) => {
    const nm = lname(n);
    if (nm === 'r') {
      const f = runFmt(base, kid(n, 'rPr'));
      kids(n).forEach((c) => {
        const cn = lname(c);
        if (cn === 't') out.push({ ...f, text: c.textContent });
        else if (cn === 'tab') out.push({ ...f, text: '    ' });
        else if (cn === 'br' || cn === 'cr') { if (attr(c, 'type') !== 'page') out.push({ br: true }); }
        else if (cn === 'drawing' || cn === 'pict') { const im = imgFrom(c, ctx); if (im) out.push(im); }
        else if (cn === 'AlternateContent') { const im = imgFrom(kid(c, 'Choice') || c, ctx); if (im) out.push(im); }
      });
    } else if (['hyperlink', 'smartTag', 'sdt', 'sdtContent', 'fldSimple', 'ins', 'customXml'].includes(nm)) {
      collectRuns(n, base, ctx, out);
    }
  });
}

function mergeRuns(runs) {
  const out = [];
  runs.forEach((r) => {
    const last = out[out.length - 1];
    if (last && r.text != null && last.text != null && fmtKey(last) === fmtKey(r)) last.text += r.text;
    else out.push({ ...r });
  });
  return out;
}

function parseParagraph(p, ctx) {
  const pPrEl = kid(p, 'pPr');
  const own = parsePPr(pPrEl);
  const styleId = attr(kid(pPrEl || p, 'pStyle'), 'val');
  const chain = styleChain(ctx.styles, styleId);
  const baseStyle = chain.length ? chain : styleChain(ctx.styles, Object.keys(ctx.styles.map).find((k) => ctx.styles.map[k].def));
  let pp = { ...ctx.styles.defaults.p };
  let rp = { ...ctx.styles.defaults.r };
  baseStyle.forEach((s) => { pp = { ...pp, ...s.p }; rp = { ...rp, ...s.r }; });
  pp = { ...pp, ...own };
  const runs = [];
  collectRuns(p, rp, ctx, runs);
  const blk = { t: 'p', align: pp.align || 'left', after: pp.after != null ? pp.after : 0, before: pp.before || 0, ind: pp.ind || 0, list: Boolean(pp.list), runs: mergeRuns(runs) };
  blk.size = rp.sz || 0;
  return blk;
}

function parseTable(tbl, ctx) {
  const pr = kid(tbl, 'tblPr');
  const style = attr(kid(pr || tbl, 'tblStyle'), 'val') || '';
  const tb = pr && kid(pr, 'tblBorders');
  let borders = /grid|cuadr/i.test(style) || styleChain(ctx.styles, style).some((x) => x.tb) || Boolean(tb && kids(tb).some((b) => !['nil', 'none'].includes(attr(b, 'val'))));
  const grid = kid(tbl, 'tblGrid');
  const widths = grid ? kids(grid, 'gridCol').map((g) => pt(attr(g, 'w'))) : [];
  const rows = [];
  const open = {}; // columna -> celda con vMerge abierta
  kids(tbl, 'tr').forEach((tr) => {
    const cells = [];
    let col = 0;
    kids(tr, 'tc').forEach((tc) => {
      const tcPr = kid(tc, 'tcPr');
      const span = Number(attr(kid(tcPr || tc, 'gridSpan'), 'val') || 1);
      const vm = kid(tcPr || tc, 'vMerge');
      const shd = kid(tcPr || tc, 'shd');
      const fill = shd && attr(shd, 'fill') && attr(shd, 'fill') !== 'auto' ? '#' + attr(shd, 'fill') : '';
      if (tcPr && kid(tcPr, 'tcBorders')) borders = true;
      const cell = { colSpan: span, rowSpan: 1, fill, blocks: [] };
      if (vm && attr(vm, 'val') !== 'restart') { cell.skip = true; if (open[col]) open[col].rowSpan++; }
      else {
        if (vm) open[col] = cell; else delete open[col];
        cell.blocks = parseBlocks(tc, ctx);
      }
      cells.push(cell);
      col += span;
    });
    rows.push({ cells });
  });
  return { t: 'table', widths, borders, rows };
}

function parseBlocks(parent, ctx) {
  const out = [];
  kids(parent).forEach((n) => {
    const nm = lname(n);
    if (nm === 'p') out.push(parseParagraph(n, ctx));
    else if (nm === 'tbl') out.push(parseTable(n, ctx));
    else if (nm === 'sdt') { const c = kid(n, 'sdtContent'); if (c) out.push(...parseBlocks(c, ctx)); }
  });
  if (!out.length) out.push({ t: 'p', align: 'left', after: 0, before: 0, ind: 0, list: false, runs: [] });
  return out;
}

async function build(zip, max, quality) {
  const docXml = await zip.file('word/document.xml').async('string');
  const rels = parseRels(zip.file('word/_rels/document.xml.rels') && (await zip.file('word/_rels/document.xml.rels').async('string')));
  const stylesF = zip.file('word/styles.xml');
  const styles = parseStyles(stylesF ? xml(await stylesF.async('string')) : null);
  const doc = xml(docXml);
  const body = doc.getElementsByTagName('w:body')[0];
  const media = await loadMedia(zip, rels, max, quality);
  const ctx = makeCtx(styles, media);
  let blocks = parseBlocks(body, ctx);
  // página y márgenes
  const sect = kids(body, 'sectPr').pop();
  let page = { ...PAGE_DEFAULT };
  let headerRid = null; let footerRid = null;
  if (sect) {
    const sz = kid(sect, 'pgSz'); const mg = kid(sect, 'pgMar');
    if (sz) page = { ...page, w: pt(attr(sz, 'w')), h: pt(attr(sz, 'h')) };
    if (mg) page = { ...page, mt: pt(attr(mg, 'top')), mr: pt(attr(mg, 'right')), mb: pt(attr(mg, 'bottom')), ml: pt(attr(mg, 'left')) };
    const hr = kids(sect, 'headerReference').find((h) => attr(h, 'type') === 'default'); if (hr) headerRid = hr.getAttribute('r:id');
    const fr = kids(sect, 'footerReference').find((h) => attr(h, 'type') === 'default'); if (fr) footerRid = fr.getAttribute('r:id');
  }
  const part = async (rid, tag) => {
    if (!rid || !rels[rid]) return [];
    const f = zip.file('word/' + rels[rid]);
    if (!f) return [];
    const relsF = zip.file(`word/_rels/${rels[rid]}.rels`);
    const prels = parseRels(relsF ? await relsF.async('string') : '');
    const pm = await loadMedia(zip, prels, max, quality);
    const d = xml(await f.async('string'));
    const root = d.getElementsByTagName(tag)[0];
    return root ? parseBlocks(root, makeCtx(styles, pm)) : [];
  };
  const head = await part(headerRid, 'w:hdr');
  const foot = await part(footerRid, 'w:ftr');
  const isEmpty = (b) => b.t === 'p' && !b.runs.length;
  if (head.length && !head.every(isEmpty)) blocks = [...head, ...blocks];
  if (foot.length && !foot.every(isEmpty)) blocks = [...blocks, ...foot];
  // quitar el último párrafo vacío (Word siempre lo deja)
  while (blocks.length > 1 && isEmpty(blocks[blocks.length - 1])) blocks.pop();
  return { v: 1, page, font: styles.defaults.r.font || '', size: styles.defaults.r.sz || 11, blocks };
}

export async function parseDocx(file) {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  if (!zip.file('word/document.xml')) throw new Error('El archivo no parece un Word (.docx)');
  for (const [max, q] of [[500, 0.85], [320, 0.75], [200, 0.7], [120, 0.6]]) {
    const model = await build(zip, max, q);
    if (JSON.stringify(model).length < 180000) return model;
  }
  throw new Error('Tu Word tiene demasiadas imágenes pesadas. Quita fotos grandes y vuelve a subirlo.');
}

// ---------- marcadores ----------
// Reemplaza {{marcador}} dentro de los párrafos. vals: valores de texto; los bloques especiales quedan como {t: 'tabla_notas'}...
const MK = /\{\{\s*([^{}]+?)\s*\}\}/g;

function expandParagraph(b, vals) {
  const runs = b.runs;
  const joined = runs.map((r) => (r.text != null ? r.text : '￼')).join('');
  if (!MK.test(joined)) { MK.lastIndex = 0; return [b]; }
  MK.lastIndex = 0;
  const only = joined.trim().match(/^\{\{\s*([^{}]+?)\s*\}\}$/);
  if (only) {
    const key = normKey(only[1]);
    if (BLOCK_MARKERS.includes(key)) return [{ t: key }];
    if (key === 'info_html') {
      const f = runs.find((r) => r.text != null) || {};
      const lines = vals.info_lines || [];
      return lines.length ? lines.map((l, i) => ({ ...b, after: i === lines.length - 1 ? b.after : 0, runs: [{ ...f, text: l }] })) : [];
    }
  }
  // por carácter: formato de cada carácter = el de su corrida
  const chars = [];
  runs.forEach((r) => { if (r.text != null) for (const ch of r.text) chars.push({ ch, r }); else chars.push({ ch: '￼', r }); });
  const out = [];
  const push = (text, r) => {
    const last = out[out.length - 1];
    if (last && last.text != null && fmtKey(last) === fmtKey(r)) last.text += text; else out.push({ ...r, text });
  };
  const text = chars.map((c) => c.ch).join('');
  let pos = 0;
  const emitRaw = (from, to) => { for (let i = from; i < to; i++) { const { ch, r } = chars[i]; if (ch === '￼') out.push({ ...r }); else push(ch, r); } };
  let m;
  MK.lastIndex = 0;
  const chIdx = []; // índice en cadena de caracteres (puede haber pares sustitutos)
  const units = Array.from(text);
  let u = 0; const unitStart = [];
  for (const c of units) { unitStart.push(u); u += c.length; }
  const toUnit = (strIdx) => unitStart.findIndex((s) => s >= strIdx);
  void chIdx;
  while ((m = MK.exec(text))) {
    const a = toUnit(m.index); const z = m.index + m[0].length >= text.length ? units.length : toUnit(m.index + m[0].length);
    emitRaw(pos, a);
    const f = chars[a].r;
    const key = normKey(m[1]);
    if (key === 'logo_img') out.push({ ref: 'logo', w: 64, h: 64 });
    else if (key === 'foto_img') out.push({ ref: 'foto', w: 62, h: 62 });
    else if (key === 'info_html') (vals.info_lines || []).forEach((l, i) => { if (i) out.push({ br: true }); push(l, f); });
    else if (BLOCK_MARKERS.includes(key)) { /* en línea no aplica: se ignora */ }
    else {
      const v = String(vals[key] != null ? vals[key] : '');
      v.split('\n').forEach((line, i) => { if (i) out.push({ br: true }); if (line) push(line, f); });
    }
    pos = z;
  }
  emitRaw(pos, chars.length);
  return [{ ...b, runs: out }];
}

export function expandBlocks(blocks, vals) {
  const out = [];
  blocks.forEach((b) => {
    if (b.t === 'p') out.push(...expandParagraph(b, vals));
    else if (b.t === 'table') out.push({ ...b, rows: b.rows.map((r) => ({ cells: r.cells.map((c) => ({ ...c, blocks: c.skip ? [] : expandBlocks(c.blocks, vals) })) })) });
    else out.push(b);
  });
  return out;
}

// Plantilla de Word sin {{datos_estudiante}}: el cuadro del diseñador se pone justo encima de la tabla de notas
const hasBlock = (blocks, t) => blocks.some((b) => b.t === t || (b.t === 'table' && b.rows.some((r) => r.cells.some((c) => hasBlock(c.blocks || [], t)))));
function putBefore(blocks, t, nb) {
  const i = blocks.findIndex((b) => b.t === t);
  if (i >= 0) { blocks.splice(i, 0, nb); return true; }
  return blocks.some((b) => b.t === 'table' && b.rows.some((r) => r.cells.some((c) => putBefore(c.blocks || [], t, nb))));
}
export function injectDatos(blocks) {
  if (hasBlock(blocks, 'datos_estudiante')) return blocks;
  const copy = JSON.parse(JSON.stringify(blocks));
  putBefore(copy, 'tabla_notas', { t: 'datos_estudiante' });
  return copy;
}

export const usesNotes = (m) => /\{\{\s*tabla[ _-]?notas\s*\}\}/i.test(JSON.stringify(m.blocks));
