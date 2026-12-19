// PDF real (texto vectorial, no captura de pantalla) con pdfmake.
// Cada plantilla integrada tiene su maquetación; el diseño (fuente, color, hoja) viene de getDesign().
import { gkey, nkey, studentAvg, ranking, fullName } from '../store';
import { fmt, levelOf, levelClass, ranges } from './scale';
import { compList, plainValues, designFor, renderBulletin } from './templates';
import { htmlToPdfBlob } from './htmlpdf';
import { mapFont } from './design';
import { isDocx, readModel, withoutFonts, expandBlocks, injectDatos } from './docx';
import { getLayout, rowsOf, shortLabel, UNITS } from './layout';
import { getMio, infoRows, fieldLabel } from './mio';

export const PDF_TEMPLATES = ['clasico', 'colombia', 'moderno', 'descriptivo'];
// Plantillas integradas y de Word: PDF fiel. Plantillas HTML propias: se usa el diseño integrado más parecido (según el estilo de tabla).
export const canPdf = () => true;
export const pdfIsExact = () => true; // HTML propio: se dibuja tal cual se ve (htmlpdf.js)

const LV_COLOR = { sup: '#146c34', alt: '#1a4f9c', bas: '#8a5a00', baj: '#a3201a' };
const GRID = '#bdbdbd';

// pdfmake solo lee PNG/JPEG: se convierte el logo (webp) y se recorta la foto en círculo
function loadImg(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
}
const imgCache = new Map();
async function toPng(src, { circle = false, size = 0 } = {}) {
  if (!src) return null;
  const key = (circle ? 'c' : 'p') + size + src.length + src.slice(-32);
  if (imgCache.has(key)) return imgCache.get(key);
  let out = null;
  try {
    const img = await loadImg(src);
    let sw = img.naturalWidth, sh = img.naturalHeight;
    let sx = 0, sy = 0, cw = sw, ch = sh;
    if (circle) {
      const m = Math.min(sw, sh);
      sx = (sw - m) / 2; sy = (sh - m) / 2; sw = sh = m;
      cw = ch = size || 240;
    } else if (size && Math.max(sw, sh) > size) {
      const k = size / Math.max(sw, sh);
      cw = Math.round(sw * k); ch = Math.round(sh * k);
    }
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    if (circle) { ctx.beginPath(); ctx.arc(cw / 2, ch / 2, cw / 2, 0, Math.PI * 2); ctx.clip(); }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
    out = { url: c.toDataURL('image/png'), w: cw, h: ch };
  } catch (e) { out = null; }
  imgCache.set(key, out);
  return out;
}

const fit = (im, max) => {
  const k = Math.min(max / im.w, max / im.h);
  return { width: im.w * k, height: im.h * k };
};

// ---------- piezas ----------
function header(ctx) {
  const { school, logo, align } = ctx;
  const lines = String(school.info || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const txt = {
    stack: [
      { text: String(school.name || '').toUpperCase(), bold: true, fontSize: 13, alignment: align, margin: [0, 0, 0, 2] },
      ...lines.map((l) => ({ text: l, fontSize: 8.2, alignment: align, margin: [0, 1, 0, 0] })),
    ],
  };
  if (!logo) return { ...txt, margin: [0, 0, 0, 8] };
  return {
    columns: [{ image: logo.url, ...fit(logo, 63), margin: [0, 0, 0, 0] }, { ...txt, width: '*', margin: [10, 4, 0, 0] }],
    columnGap: 6,
    margin: [0, 0, 0, 8],
  };
}

function notesTable(ctx, style, headColor, headInk, thin) {
  const { rows, boldFont } = ctx;
  const head = (t, al) => ({ text: t, bold: true, fontSize: 8.2, color: headInk, fillColor: headColor, alignment: al || 'left' });
  const lvText = (r) => ({ text: r.level || '—', bold: true, alignment: 'center', color: LV_COLOR[levelClass(r.level)] || '#151515', margin: [0, 2, 0, 0] });
  const list = (r) => (r.comps.length ? { ul: r.comps, fontSize: 8.6, margin: [0, 0, 0, 0] } : { text: '—' });
  const nm = (r) => ({ text: r.name, bold: true });
  const layout = {
    hLineWidth: () => (thin ? 0.4 : 0.6), vLineWidth: () => (thin ? 0 : 0.6),
    hLineColor: () => (thin ? '#dcdcdc' : GRID), vLineColor: () => GRID,
    paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => 3.5, paddingBottom: () => 3.5,
  };
  let widths, body;
  if (style === 'clasico') {
    widths = ['*', '58%', 46];
    body = [[head('Materia'), head('Competencias'), head('Nota', 'center')]];
    rows.forEach((r) => {
      const cs = r.comps.length ? r.comps : ['—'];
      cs.forEach((c, i) => {
        body.push([
          i === 0 ? { ...nm(r), rowSpan: cs.length } : {},
          { text: c, fontSize: 8.6 },
          i === 0 ? { text: r.gradeTxt, bold: true, alignment: 'center', rowSpan: cs.length } : {},
        ]);
      });
    });
    widths = [90, '*', 40];
  } else if (style === 'colombia') {
    widths = [86, '*', 52, 56];
    body = [[head('Asignatura'), head('Competencias evaluadas'), head('Valoración', 'center'), head('Desempeño', 'center')]];
    rows.forEach((r) => body.push([nm(r), list(r), { text: r.gradeTxt, bold: true, alignment: 'center' }, lvText(r)]));
  } else {
    widths = [90, '*', 64];
    body = [[head('Asignatura'), head('Competencias evaluadas'), head('Desempeño', 'center')]];
    rows.forEach((r) => body.push([nm(r), list(r), lvText(r)]));
  }
  void boldFont;
  return { table: { headerRows: 1, widths, body, dontBreakRows: true }, layout, margin: [0, 8, 0, 0] };
}

function infoGrid(pairs, photo, plain) {
  // pairs: [[k, v, k2, v2]...]; foto a la derecha
  const k = (t) => (plain ? { text: t, bold: true, fontSize: 8.2 } : { text: t, bold: true, fontSize: 8.2, fillColor: '#f3f3f3' });
  const body = pairs.map((r, i) => {
    const cells = r.length === 2 ? [k(r[0]), { text: r[1], colSpan: 3 }, {}, {}] : [k(r[0]), { text: r[1] }, k(r[2]), { text: r[3] }];
    if (photo) cells.push(i === 0 ? { image: photo.url, ...fit(photo, 62), rowSpan: pairs.length, alignment: 'center', margin: [0, 4, 0, 0] } : {});
    return cells;
  });
  return {
    table: { widths: photo ? [64, '*', 64, '*', 76] : [64, '*', 64, '*'], body },
    layout: { hLineWidth: () => (plain ? 0 : 0.6), vLineWidth: () => (plain ? 0 : 0.6), hLineColor: () => GRID, vLineColor: () => GRID, paddingTop: () => 3, paddingBottom: () => 3, paddingLeft: () => 5, paddingRight: () => 5 },
    margin: [0, 0, 0, 0],
  };
}

function plainMeta(ctx) {
  const { student, group, periodName, school, photo } = ctx;
  const row = (k, v, i) => [
    { text: k, bold: true, border: [false, false, false, false] },
    { text: v, border: [false, false, false, false] },
    i === 0 && photo ? { image: photo.url, ...fit(photo, 62), rowSpan: 4, alignment: 'center', border: [false, false, false, false] } : { text: '', border: [false, false, false, false] },
  ];
  const body = [
    row('Estudiante:', fullName(student), 0),
    row('Grado:', group.name || '', 1),
    row('Periodo:', `${periodName} · ${school.anio}`, 2),
    row('Jornada:', group.jornada || '', 3),
  ];
  return { table: { widths: [64, '*', 86], body }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 2, paddingBottom: () => 2, paddingLeft: () => 3, paddingRight: () => 3 } };
}

function obsBox(ctx) {
  if (!getLayout(ctx.state)['obs']) return null;
  if (!ctx.note.obs) return null;
  return {
    table: { widths: ['*'], body: [[{ stack: [{ text: 'Observaciones', bold: true, fontSize: 8.6, margin: [0, 0, 0, 2] }, { text: ctx.note.obs, fontSize: 8.8 }], margin: [3, 2, 3, 4] }]] },
    layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => GRID, vLineColor: () => GRID },
    margin: [0, 10, 0, 0],
  };
}

function scaleBox(ctx) {
  if (!getLayout(ctx.state)['esc']) return null;
  const rs = ranges(ctx.state.scale);
  return {
    table: {
      widths: rs.map(() => '*'),
      body: [
        [{ text: 'Escala de valoración', colSpan: rs.length, bold: true, alignment: 'center', fillColor: '#f0f0f0', fontSize: 8 }, ...rs.slice(1).map(() => ({}))],
        rs.map(([n, a, b]) => ({ text: [{ text: n, bold: true }, `\n${a} – ${b}`], alignment: 'center', fontSize: 8 })),
      ],
    },
    layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => GRID, vLineColor: () => GRID, paddingTop: () => 3, paddingBottom: () => 3 },
    margin: [0, 10, 0, 0],
    unbreakable: true,
  };
}

function signatures(ctx) {
  if (!getLayout(ctx.state)['sig']) return null;
  const { school, group } = ctx;
  const cell = (nm, label) => ({ stack: [{ text: nm || ' ', bold: true, fontSize: 8.6 }, { text: label, fontSize: 8.4 }], alignment: 'center', border: [false, true, false, false], margin: [0, 2, 0, 0] });
  const gap = { text: '', border: [false, false, false, false] };
  return {
    table: { widths: ['*', 36, '*'], body: [[cell(group.teacher, school.firmaIzq), gap, cell(school.rector, school.firmaDer)]] },
    layout: { hLineWidth: () => 0.8, vLineWidth: () => 0, hLineColor: () => '#111', paddingLeft: () => 0, paddingRight: () => 0 },
    margin: [0, 46, 0, 0],
    unbreakable: true,
  };
}

// ---------- datos del estudiante armados con el diseñador ----------
function datosValue(c, k) {
  const v = {
    estudiante: fullName(c.student), grado: c.group.name || '', jornada: c.group.jornada || '', documento: c.student.doc || '',
    periodo: c.periodName, fallas: c.note.fallas || '0', puesto: `${c.puesto} de ${c.rk.total}`, docente: c.group.teacher || '',
    promedio: c.avgTxt, desempeno: c.avgLevel || '',
  };
  return v[k] == null ? '' : v[k];
}

function datosTable(c, rows, photo) {
  const kc = (t, l) => ({ text: t, bold: true, fontSize: 8.2, fillColor: '#f3f3f3', colSpan: l });
  const body = rows.map((r, i) => {
    const [l, v] = UNITS[r.length];
    const cells = [];
    r.forEach((k) => {
      cells.push(kc(shortLabel(k), l)); for (let x = 1; x < l; x++) cells.push({});
      cells.push({ text: datosValue(c, k), colSpan: v }); for (let x = 1; x < v; x++) cells.push({});
    });
    if (photo) cells.push(i === 0 ? { image: photo.url, ...fit(photo, 62), rowSpan: rows.length, alignment: 'center', margin: [0, 4, 0, 0] } : {});
    return cells;
  });
  return {
    table: { widths: [...Array(12).fill('*'), ...(photo ? [76] : [])], body },
    layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => GRID, vLineColor: () => GRID, paddingTop: () => 3, paddingBottom: () => 3, paddingLeft: () => 5, paddingRight: () => 5 },
  };
}

// Si el colegio armó sus propias filas, reemplazan el cuadro de datos de la plantilla incluida
function customDatos(c) {
  const cfg = getLayout(c.state);
  return cfg.rows ? datosTable(c, cfg.rows, cfg.photo ? c.photo : null) : null;
}

// ---------- "Mi boletín" (diseñador sencillo) ----------
function mioHeader(c, cfg) {
  const ink = cfg.band ? c.ink : undefined;
  const al = cfg.text;
  const lines = String(c.school.info || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const txt = {
    stack: [
      { text: String(c.school.name || '').toUpperCase(), bold: true, fontSize: 13, alignment: al, color: ink, margin: [0, 0, 0, 2] },
      ...lines.map((l) => ({ text: l, fontSize: 8.2, alignment: al, color: ink, margin: [0, 1, 0, 0] })),
    ],
  };
  const lg = c.logo && cfg.logo !== 'none' ? { image: c.logo.url, ...fit(c.logo, cfg.logo === 'center' ? 56 : 63) } : null;
  let node;
  if (!lg) node = txt;
  else if (cfg.logo === 'center') node = { stack: [{ ...lg, alignment: 'center', margin: [0, 0, 0, 4] }, txt] };
  else if (cfg.logo === 'right') node = { columns: [{ ...txt, width: '*', margin: [0, 4, 10, 0] }, { ...lg, width: 'auto' }], columnGap: 6 };
  else node = { columns: [{ ...lg, width: 'auto' }, { ...txt, width: '*', margin: [10, 4, 0, 0] }], columnGap: 6 };
  if (!cfg.band) return { ...node, margin: [0, 0, 0, 8] };
  return {
    table: { widths: ['*'], body: [[{ ...node, fillColor: c.color }]] },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 9, paddingBottom: () => 9, paddingLeft: () => 12, paddingRight: () => 12, fillColor: () => c.color },
    margin: [0, 0, 0, 8],
  };
}

function mioValue(c, k) {
  const v = {
    estudiante: fullName(c.student), grado: c.group.name || '', jornada: c.group.jornada || '', documento: c.student.doc || '',
    periodo: c.periodName, fallas: c.note.fallas || '0', puesto: `${c.puesto} de ${c.rk.total}`, docente: c.group.teacher || '',
  };
  return v[k] == null ? '' : v[k];
}

function mioLayout(c) {
  const cfg = getMio(c.state);
  const out = [mioHeader(c, cfg)];
  const t = `${c.school.titulo} · ${c.periodName} · ${c.school.anio}`;
  if (cfg.title === 1) out.push({ text: t, bold: true, fontSize: 12, alignment: 'center', margin: [0, 2, 0, 8] });
  if (cfg.title === 2) {
    out.push({
      table: { widths: ['*'], body: [[{ text: t.toUpperCase(), bold: true, color: c.ink, fillColor: c.color, alignment: 'center', fontSize: 9, characterSpacing: 0.3 }]] },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 5, paddingBottom: () => 5 },
      margin: [0, 0, 0, 8],
    });
  }
  const pairs = infoRows(cfg).map((r) => (r[0] === 'estudiante' ? [fieldLabel('estudiante'), mioValue(c, 'estudiante')]
    : r.length === 2 ? [fieldLabel(r[0]), mioValue(c, r[0]), fieldLabel(r[1]), mioValue(c, r[1])] : [fieldLabel(r[0]), mioValue(c, r[0])]));
  out.push(customDatos(c) || infoGrid(pairs, cfg.photo ? c.photo : null, !cfg.grid));
  const head = cfg.head === 'color' ? [c.color, c.ink] : cfg.head === 'blanco' ? ['#ffffff', c.color] : ['#f0f0f0', '#151515'];
  out.push(notesTable(c, cfg.table, head[0], head[1], cfg.head === 'blanco'));
  if (cfg.sum) {
    out.push({
      table: { widths: ['*', 'auto'], body: [[
        { text: [{ text: 'Promedio del periodo: ' }, { text: c.avgTxt, bold: true }, { text: c.avgLevel ? ` · ${c.avgLevel}` : '' }], fillColor: '#f7f7f7', fontSize: 9.8 },
        { text: [{ text: 'Puesto: ' }, { text: c.puesto, bold: true }, { text: ` de ${c.rk.total}` }], fillColor: '#f7f7f7', fontSize: 9.8, alignment: 'right' },
      ]] },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 5, paddingBottom: () => 5, paddingLeft: () => 8, paddingRight: () => 8 },
      margin: [0, 8, 0, 0],
    });
  }
  [obsBox(c), scaleBox(c), signatures(c)].forEach((x) => { if (x) out.push(x); });
  return out;
}

// ---------- plantillas ----------
const LAYOUTS = {
  mio: mioLayout,
  clasico: (c) => [
    header({ ...c, align: 'center' }),
    { text: c.school.titulo, bold: true, fontSize: 12, alignment: 'center', margin: [0, 6, 0, 8] },
    customDatos(c) || plainMeta(c),
    { text: 'Evaluación de competencias', bold: true, fontSize: 9.8, alignment: 'center', margin: [0, 12, 0, 0] },
    notesTable(c, 'clasico', '#f0f0f0', '#151515'),
    { text: [{ text: 'Promedio general: ' }, { text: c.avgTxt, bold: true }], alignment: 'right', fontSize: 9.8, margin: [0, 10, 0, 0] },
    obsBox(c), signatures(c),
  ],
  colombia: (c) => [
    header({ ...c, align: 'center' }),
    {
      table: { widths: ['*'], body: [[{ text: `${c.school.titulo} · ${c.periodName} · ${c.school.anio}`.toUpperCase(), bold: true, color: c.ink, fillColor: c.color, alignment: 'center', fontSize: 9, characterSpacing: 0.3 }]] },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 5, paddingBottom: () => 5 },
      margin: [0, 0, 0, 8],
    },
    customDatos(c) || infoGrid([['Estudiante', fullName(c.student)], ['Grado', c.group.name || '', 'Jornada', c.group.jornada || ''], ['Documento', c.student.doc || '', 'Inasistencias', c.note.fallas || '0']], c.photo),
    notesTable(c, 'colombia', c.color, c.ink),
    {
      table: { widths: ['*', 'auto'], body: [[
        { text: [{ text: 'Promedio del periodo: ' }, { text: c.avgTxt, bold: true }, { text: c.avgLevel ? ` · ${c.avgLevel}` : '' }], fillColor: '#f7f7f7', fontSize: 9.8 },
        { text: [{ text: 'Puesto: ' }, { text: c.puesto, bold: true }, { text: ` de ${c.rk.total}` }], fillColor: '#f7f7f7', fontSize: 9.8, alignment: 'right' },
      ]] },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 5, paddingBottom: () => 5, paddingLeft: () => 8, paddingRight: () => 8 },
      margin: [0, 8, 0, 0],
    },
    obsBox(c), scaleBox(c), signatures(c),
  ],
  moderno: (c) => [
    {
      table: { widths: ['*'], body: [[{
        columns: [
          ...(c.logo ? [{ table: { widths: [54], body: [[{ image: c.logo.url, ...fit(c.logo, 46), alignment: 'center', fillColor: '#ffffff', margin: [0, 3, 0, 3] }]] }, layout: 'noBorders', width: 56 }] : []),
          { stack: [
            { text: String(c.school.name || '').toUpperCase(), bold: true, fontSize: 13.5, color: c.ink },
            ...String(c.school.info || '').split('\n').map((x) => x.trim()).filter(Boolean).map((l) => ({ text: l, fontSize: 7.8, color: c.ink, margin: [0, 1, 0, 0] })),
          ], margin: [c.logo ? 10 : 0, 2, 0, 0] },
        ],
        fillColor: c.color,
      }]] },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 10, paddingBottom: () => 10, paddingLeft: () => 13, paddingRight: () => 13, fillColor: () => c.color },
    },
    ...(customDatos(c) ? [{ text: `${c.school.titulo} · ${c.periodName} · ${c.school.anio}`, color: '#555', fontSize: 9, margin: [0, 14, 0, 6] }, customDatos(c)] : [
    {
      columns: [
        ...(c.photo ? [{ image: c.photo.url, ...fit(c.photo, 46), width: 50 }] : []),
        { stack: [{ text: fullName(c.student), bold: true, fontSize: 15 }, { text: `${c.school.titulo} · ${c.periodName} · ${c.school.anio}`, color: '#555', fontSize: 9, margin: [0, 3, 0, 0] }], margin: [c.photo ? 6 : 0, 4, 0, 0] },
      ],
      margin: [0, 14, 0, 4],
    },
    {
      text: [
        { text: 'Grado ' }, { text: c.group.name || '—', bold: true, color: c.color }, { text: '     Jornada ' }, { text: c.group.jornada || '—', bold: true, color: c.color },
        { text: '     Inasistencias ' }, { text: c.note.fallas || '0', bold: true, color: c.color },
      ],
      fontSize: 9, margin: [0, 4, 0, 6],
    }
    ]),
    notesTable(c, 'colombia', '#ffffff', c.color, true),
    {
      table: { widths: ['*', '*', '*'], body: [[
        { stack: [{ text: c.avgTxt, bold: true, fontSize: 15, color: c.color }, { text: 'Promedio', fontSize: 8.4 }], alignment: 'center' },
        { stack: [{ text: c.avgLevel || '—', bold: true, fontSize: 15, color: c.color }, { text: 'Desempeño', fontSize: 8.4 }], alignment: 'center' },
        { stack: [{ text: `${c.puesto} / ${c.rk.total}`, bold: true, fontSize: 15, color: c.color }, { text: 'Puesto', fontSize: 8.4 }], alignment: 'center' },
      ]] },
      layout: { hLineWidth: () => 0.7, vLineWidth: () => 0.7, hLineColor: () => '#d6d6d6', vLineColor: () => '#d6d6d6', paddingTop: () => 6, paddingBottom: () => 6 },
      margin: [0, 10, 0, 0],
      unbreakable: true,
    },
    obsBox(c), scaleBox(c), signatures(c),
  ],
  descriptivo: (c) => [
    header({ ...c, align: 'center' }),
    { text: c.school.titulo, bold: true, fontSize: 12, alignment: 'center', margin: [0, 6, 0, 8] },
    customDatos(c) || plainMeta(c),
    notesTable(c, 'descriptivo', c.color, c.ink),
    { text: [{ text: 'Desempeño general del periodo: ' }, { text: c.avgLevel || '—', bold: true }], fontSize: 9.8, margin: [0, 10, 0, 0] },
    obsBox(c), scaleBox(c), signatures(c),
  ],
};

function readableInk(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111111' : '#ffffff';
}

async function studentCtx(state, student, p, design, logo) {
  const sc = state.scale;
  const group = state.groups.find((g) => g.id === student.groupId) || {};
  const subs = state.subjects.filter((x) => x.groupId === student.groupId);
  const rows = subs.map((sub) => {
    const g = state.grades[gkey(student.id, sub.id, p)];
    return { name: sub.name, comps: compList(sub.comp && sub.comp[p]), gradeTxt: fmt(sc, g), level: levelOf(sc, g) };
  });
  const avg = studentAvg(state, student.id, student.groupId, p);
  const rk = ranking(state, student.groupId, p);
  const photo = student.photo ? await toPng(student.photo, { circle: true, size: 200 }) : null;
  return {
    state, school: state.school, student, group, rows, logo, photo,
    note: state.notes[nkey(student.id, p)] || {},
    periodName: state.periods[p] || `Periodo ${p + 1}`,
    avgTxt: avg === null ? '—' : fmt(sc, avg),
    avgLevel: avg === null ? '' : levelOf(sc, avg),
    puesto: rk.map[student.id] ? String(rk.map[student.id]) : '—',
    rk, color: design.color, ink: readableInk(design.color),
  };
}

// ---------- plantillas de Word ----------
const PDF_FONT = { sans: 'Helvetica', serif: 'Times', mono: 'Courier' };
const pdfFont = (name) => PDF_FONT[mapFont(name)];

function dxFonts(blocks, set) {
  blocks.forEach((b) => {
    if (b.t === 'p') b.runs.forEach((r) => r.font && set.add(pdfFont(r.font)));
    else if (b.t === 'table') b.rows.forEach((r) => r.cells.forEach((c) => dxFonts(c.blocks || [], set)));
  });
}
function dxImages(blocks, list) {
  blocks.forEach((b) => {
    if (b.t === 'p') b.runs.forEach((r) => r.img && list.push(r.img));
    else if (b.t === 'table') b.rows.forEach((r) => r.cells.forEach((c) => dxImages(c.blocks || [], list)));
  });
}

function dxParagraph(b, c, imgs, model) {
  const size = b.size || model.size || 11;
  const textRuns = [];
  const pics = [];
  b.runs.forEach((r) => {
    if (r.br) textRuns.push({ text: '\n' });
    else if (r.img) { const im = imgs[r.img]; if (im) pics.push({ image: im.url, width: r.w, height: r.h }); }
    else if (r.ref) {
      const im = r.ref === 'logo' ? c.logo : c.photo;
      if (im) pics.push({ image: im.url, ...fit(im, r.w) });
    } else {
      const o = { text: r.caps ? r.text.toUpperCase() : r.text };
      if (r.b) o.bold = true;
      if (r.i) o.italics = true;
      if (r.u) o.decoration = 'underline';
      if (r.sz) o.fontSize = r.sz;
      if (r.color) o.color = r.color;
      if (r.font) o.font = pdfFont(r.font);
      textRuns.push(o);
    }
  });
  const hasText = textRuns.some((r) => String(r.text).trim());
  const margin = [b.ind || 0, b.before || 0, 0, b.after || 0];
  const text = { text: [...(b.list ? [{ text: '• ' }] : []), ...textRuns], alignment: b.align, fontSize: size, lineHeight: 1.1, margin };
  if (!pics.length) return hasText ? text : { text: ' ', fontSize: size, margin };
  if (!hasText) return pics.length === 1 ? { ...pics[0], alignment: b.align, margin } : { columns: pics.map((x) => ({ ...x, width: x.width })), columnGap: 6, margin };
  if (pics.length === 1) return { columns: [{ ...pics[0], width: pics[0].width }, { ...text, width: '*', margin: [0, 2, 0, 0] }], columnGap: 8, margin: [b.ind || 0, b.before || 0, 0, b.after || 0] };
  return { stack: [...pics.map((x) => ({ ...x, alignment: b.align })), text] };
}

function dxBlocks(blocks, c, imgs, model, avail) {
  return blocks.map((b) => {
    if (b.t === 'p') return dxParagraph(b, c, imgs, model);
    if (b.t === 'tabla_notas') return { ...notesTable(c, c.tableStyle, '#f0f0f0', '#151515'), fontSize: 9, margin: [0, 8, 0, 8] };
    if (b.t === 'datos_estudiante') return datosTable(c, rowsOf(getLayout(c.state)), null);
    if (b.t === 'escala') { const o = scaleBox(c); return o ? { ...o, fontSize: 9 } : null; }
    if (b.t === 'firmas') { const o = signatures(c); return o ? { ...o, fontSize: 9 } : null; }
    if (b.t === 'observacion_bloque') { const o = obsBox(c); return o ? { ...o, fontSize: 9 } : null; }
    if (b.t === 'table') {
      const total = b.widths.reduce((a, x) => a + x, 0);
      const ncols = Math.max(1, ...b.rows.map((r) => r.cells.reduce((a, x) => a + x.colSpan, 0)));
      const net = avail - ncols * 8 - 2; // el relleno de cada celda se suma al ancho de la columna
      const widths = b.widths.length === ncols && total > 0 ? b.widths.map((w) => Math.max(8, (w / total) * net)) : Array(ncols).fill('*');
      const body = b.rows.map((r) => {
        const row = [];
        r.cells.forEach((cell) => {
          if (cell.skip) { for (let k = 0; k < cell.colSpan; k++) row.push({}); return; }
          const inner = dxBlocks(cell.blocks, c, imgs, model, avail / ncols).filter(Boolean);
          const node = { stack: inner.length ? inner : [{ text: ' ' }] };
          if (cell.colSpan > 1) node.colSpan = cell.colSpan;
          if (cell.rowSpan > 1) node.rowSpan = cell.rowSpan;
          if (cell.fill) node.fillColor = cell.fill;
          row.push(node);
          for (let k = 1; k < cell.colSpan; k++) row.push({});
        });
        while (row.length < ncols) row.push({});
        return row;
      });
      return {
        table: { widths, body, dontBreakRows: true },
        layout: { hLineWidth: () => (b.borders ? 0.7 : 0), vLineWidth: () => (b.borders ? 0.7 : 0), hLineColor: () => '#444', vLineColor: () => '#444', paddingLeft: () => 4, paddingRight: () => 4, paddingTop: () => 2, paddingBottom: () => 2 },
      };
    }
    return null;
  }).filter(Boolean);
}

async function studentContent(state, student, p, tpl, design, logo, imgs) {
  const c = await studentCtx(state, student, p, design, logo);
  if (isDocx(tpl)) {
    const model = design.fontSet ? withoutFonts(readModel(tpl)) : readModel(tpl);
    c.tableStyle = tpl.tableStyle || 'clasico';
    const expanded = expandBlocks(model.blocks, plainValues(state, student, p));
    const blocks = getLayout(state).rows ? injectDatos(expanded) : expanded;
    const avail = model.page.w - model.page.ml - model.page.mr;
    return dxBlocks(blocks, c, imgs, model, avail);
  }
  const key = tpl.builtin ? tpl.id : { colombia: 'colombia', descriptivo: 'descriptivo' }[tpl.tableStyle] || 'clasico';
  return (LAYOUTS[key] || LAYOUTS.clasico)(c).filter(Boolean);
}

let libPromise;
async function lib() {
  if (!libPromise) {
    libPromise = import('pdfmake/build/pdfmake').then((m) => {
      const pm = m.default || m;
      pm.fonts = {
        Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italics: 'Helvetica-Oblique', bolditalics: 'Helvetica-BoldOblique' },
        Times: { normal: 'Times-Roman', bold: 'Times-Bold', italics: 'Times-Italic', bolditalics: 'Times-BoldItalic' },
        Courier: { normal: 'Courier', bold: 'Courier-Bold', italics: 'Courier-Oblique', bolditalics: 'Courier-BoldOblique' },
      };
      return pm;
    });
  }
  return libPromise;
}

// Las métricas de las letras estándar (.afm) se descargan solo cuando se genera un PDF
const AFM = {
  Helvetica: ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'],
  Times: ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'],
  Courier: ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'],
};
async function ensureFont(pm, family) {
  pm.vfs = pm.vfs || {};
  await Promise.all(AFM[family].map(async (n) => {
    const key = `data/${n}.afm`;
    if (pm.vfs[key]) return;
    const r = await fetch(`${process.env.PUBLIC_URL || '.'}/afm/${n}.afm`);
    if (!r.ok) throw new Error('No se pudo cargar la tipografía');
    pm.vfs[key] = await r.text();
  }));
}

// Devuelve el PDF como Blob. students: lista de estudiantes (uno por página o más si no caben).
export async function buildPdf(state, students, p, template) {
  const design = designFor(state, template);
  const docx = isDocx(template);
  if (!docx && !template.builtin) {
    // Plantilla HTML propia: se dibuja exactamente como se ve en pantalla
    const force = design.fontForce ? `<style>html body,html body *{font-family:${design.fontForce}!important}</style>` : '';
    return htmlToPdfBlob(students.map((st) => { const h = renderBulletin(state, st, p, template); return force ? (/<\/head>/i.test(h) ? h.replace(/<\/head>/i, force + '</head>') : force + h) : h; }), design.pageDef, `Boletín · ${state.school.name}`);
  }
  const model = docx ? (design.fontSet ? withoutFonts(readModel(template)) : readModel(template)) : null;
  const pm = await lib();
  const fonts = new Set([design.fontDef.pdf]);
  const imgs = {};
  if (docx) {
    dxFonts(model.blocks, fonts);
    const list = [];
    dxImages(model.blocks, list);
    for (const u of [...new Set(list)]) { const im = await toPng(u, { size: 600 }); if (im) imgs[u] = im; }
  }
  await Promise.all([...fonts].map((f) => ensureFont(pm, f)));
  const logo = state.school.logo ? await toPng(state.school.logo, { size: 400 }) : null;
  const content = [];
  for (let i = 0; i < students.length; i++) {
    const part = await studentContent(state, students[i], p, template, design, logo, imgs);
    if (i > 0 && part.length) part[0] = { ...part[0], pageBreak: 'before' };
    content.push(...part);
  }
  const pg = docx ? model.page : null;
  const doc = {
    info: { title: `Boletín · ${state.school.name}`, author: state.school.name },
    pageSize: { width: design.pageDef.pt[0], height: design.pageDef.pt[1] },
    pageMargins: pg ? [pg.ml, pg.mt, pg.mr, pg.mb] : [34, 34, 34, 34],
    defaultStyle: { font: design.fontDef.pdf, fontSize: docx ? model.size || 11 : 9, lineHeight: docx ? 1.1 : 1.15, color: '#151515' },
    content,
  };
  return new Promise((resolve, reject) => {
    try { pm.createPdf(doc).getBlob((b) => resolve(b)); } catch (e) { reject(e); }
  });
}

export function savePdf(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
