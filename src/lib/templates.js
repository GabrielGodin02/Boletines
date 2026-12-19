import { fmt, levelOf, levelClass, ranges } from './scale';
import { gkey, nkey, studentAvg, ranking, fullName } from '../store';
import { getDesign, mapFont, FONTS } from './design';
import { isDocx, readModel, withoutFonts, expandBlocks, injectDatos } from './docx';
import { getLayout, rowsOf, shortLabel, UNITS } from './layout';
import { getMio, DEFAULT_MIO, infoRows, fieldLabel } from './mio';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl2br = (s) => esc(s).replace(/\n/g, '<br>');

export const compList = (txt) =>
  String(txt || '')
    .split('\n')
    .map((x) => x.replace(/^\s*[•\-–*]\s*/, '').trim())
    .filter(Boolean);

// ---------------- tablas de notas ----------------
function tablaClasico(rows) {
  const body = rows
    .map((r) => {
      const cs = r.comps.length ? r.comps : ['—'];
      return cs
        .map(
          (c, i) => `<tr>${i === 0 ? `<td rowspan="${cs.length}" class="c"><b>${esc(r.name)}</b></td>` : ''}<td>${esc(c)}</td>${
            i === 0 ? `<td rowspan="${cs.length}" class="c"><b>${r.gradeTxt}</b></td>` : ''
          }</tr>`
        )
        .join('');
    })
    .join('');
  return `<table class="notas"><thead><tr><th>Materia</th><th style="width:58%">Competencias</th><th style="width:70px;text-align:center">Nota</th></tr></thead><tbody>${body}</tbody></table>`;
}

function tablaColombia(rows) {
  const body = rows
    .map(
      (r) => `<tr><td class="asig"><b>${esc(r.name)}</b></td><td>${
        r.comps.length ? `<ul>${r.comps.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '—'
      }</td><td class="c"><b>${r.gradeTxt}</b></td><td class="c lv ${levelClass(r.level)}">${esc(r.level || '—')}</td></tr>`
    )
    .join('');
  return `<table class="notas"><thead><tr><th style="width:24%">Asignatura</th><th>Competencias evaluadas</th><th style="width:76px;text-align:center">Valoración</th><th style="width:84px;text-align:center">Desempeño</th></tr></thead><tbody>${body}</tbody></table>`;
}

function tablaDescriptivo(rows) {
  const body = rows
    .map(
      (r) => `<tr><td class="asig"><b>${esc(r.name)}</b></td><td>${
        r.comps.length ? `<ul>${r.comps.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '—'
      }</td><td class="c lv ${levelClass(r.level)}">${esc(r.level || '—')}</td></tr>`
    )
    .join('');
  return `<table class="notas"><thead><tr><th style="width:26%">Asignatura</th><th>Competencias evaluadas</th><th style="width:96px;text-align:center">Desempeño</th></tr></thead><tbody>${body}</tbody></table>`;
}

export const TABLE_STYLES = {
  clasico: { label: 'Clásica (materia · competencias · nota)', fn: tablaClasico },
  colombia: { label: 'Con valoración y desempeño', fn: tablaColombia },
  descriptivo: { label: 'Solo desempeño (sin número)', fn: tablaDescriptivo },
};

// ---------------- cuadro de datos del estudiante (diseñador) ----------------
function datosGrid(rows, vals, photo) {
  const cols = `${'<col>'.repeat(12)}${photo ? '<col style="width:100px">' : ''}`;
  const body = rows.map((r, i) => {
    const [l, v] = UNITS[r.length];
    const cells = r.map((k) => `<td class="k" colspan="${l}">${shortLabel(k)}</td><td colspan="${v}">${vals[k] || ''}</td>`).join('');
    return `<tr>${cells}${photo && i === 0 ? `<td class="ph" rowspan="${rows.length}">${photo}</td>` : ''}</tr>`;
  }).join('');
  return `<table class="dg"><colgroup>${cols}</colgroup>${body}</table>`;
}

// ---------------- contexto ----------------
export function buildContext(state, student, p, tableStyle = 'clasico') {
  const sc = state.scale;
  const sch = state.school;
  const group = state.groups.find((g) => g.id === student.groupId) || {};
  const subs = state.subjects.filter((x) => x.groupId === student.groupId);
  const rows = subs.map((sub) => {
    const g = state.grades[gkey(student.id, sub.id, p)];
    return { name: sub.name, comps: compList(sub.comp && sub.comp[p]), grade: g, gradeTxt: fmt(sc, g), level: levelOf(sc, g) };
  });
  const avg = studentAvg(state, student.id, student.groupId, p);
  const rk = ranking(state, student.groupId, p);
  const note = state.notes[nkey(student.id, p)] || {};
  const tabla = (TABLE_STYLES[tableStyle] || TABLE_STYLES.clasico).fn(rows);
  const design = getDesign(state);
  const lines = String(sch.info || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const escala = `<table class="escala"><thead><tr><th colspan="4">Escala de valoración</th></tr></thead><tbody><tr>${ranges(sc)
    .map(([n, a, b]) => `<td><b>${n}</b><br>${a} – ${b}</td>`)
    .join('')}</tr></tbody></table>`;
  const obs = note.obs ? `<div class="obs"><b>Observaciones</b><div>${nl2br(note.obs)}</div></div>` : '';
  const firmas = `<div class="firmas"><div><span class="nm">${esc(group.teacher || '')}</span>${esc(sch.firmaIzq)}</div><div><span class="nm">${esc(sch.rector || '')}</span>${esc(sch.firmaDer)}</div></div>`;

  const cfg = getLayout(state);
  const puestoTxt = rk.map[student.id] ? String(rk.map[student.id]) : '—';
  const vals = {
    estudiante: esc(fullName(student)), grado: esc(group.name || ''), jornada: esc(group.jornada || ''), documento: esc(student.doc || ''),
    periodo: esc(state.periods[p] || `Periodo ${p + 1}`), fallas: esc(note.fallas || '0'), puesto: `${puestoTxt} de ${rk.total}`,
    docente: esc(group.teacher || ''), promedio: avg === null ? '—' : fmt(sc, avg), desempeno: avg === null ? '' : levelOf(sc, avg),
  };
  const foto = student.photo ? `<img class="photo" src="${student.photo}" alt="">` : '';
  return {
    datos_estudiante: datosGrid(rowsOf(cfg), vals, ''),
    datos_foto: datosGrid(rowsOf(cfg), vals, cfg.photo ? foto : ''),
    colegio: esc(sch.name),
    info_html: lines.map((l) => `<p>${esc(l)}</p>`).join(''),
    logo_img: sch.logo ? `<img class="logo" src="${sch.logo}" alt="">` : '',
    logo_url: sch.logo || '',
    color: design.color,
    tinta: inkFor(design.color),
    fuente: design.fontDef.css,
    hoja: design.pageDef.css,
    titulo: esc(sch.titulo),
    anio: esc(sch.anio),
    estudiante: esc(fullName(student)),
    nombres: esc(student.first),
    apellidos: esc(student.last),
    documento: esc(student.doc || ''),
    foto_img: student.photo ? `<img class="photo" src="${student.photo}" alt="">` : '',
    foto_url: student.photo || '',
    grado: esc(group.name || ''),
    jornada: esc(group.jornada || ''),
    docente: esc(group.teacher || ''),
    rector: esc(sch.rector || ''),
    periodo: esc(state.periods[p] || `Periodo ${p + 1}`),
    promedio: avg === null ? '—' : fmt(sc, avg),
    desempeno_general: avg === null ? '' : levelOf(sc, avg),
    puesto: rk.map[student.id] ? String(rk.map[student.id]) : '—',
    total_estudiantes: String(rk.total),
    fallas: esc(note.fallas || '0'),
    observacion: nl2br(note.obs || ''),
    observacion_bloque: cfg.obs ? obs : '',
    fecha: new Date().toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }),
    tabla_notas: tabla,
    escala: cfg.esc ? escala : '',
    firmas: cfg.sig ? firmas : '',
    firma_izq: esc(sch.firmaIzq),
    firma_der: esc(sch.firmaDer),
  };
}

export function inkFor(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111111' : '#ffffff';
}

export const PLACEHOLDERS = [
  ['colegio', 'Nombre de la institución'],
  ['info_html', 'Líneas de resolución, DANE, NIT, dirección'],
  ['logo_img', 'Logo del colegio (etiqueta <img> lista)'],
  ['logo_url', 'Dirección de la imagen del logo, para usar en tu propio <img> o fondo'],
  ['color', 'Color del boletín (#rrggbb), el que se elige en Diseño'],
  ['fuente', 'Tipo de letra elegido en Diseño (para usar en font-family)'],
  ['hoja', 'Tamaño de hoja elegido en Diseño (para usar en @page size)'],
  ['titulo', 'Título del boletín'],
  ['anio', 'Año lectivo'],
  ['estudiante', 'Nombre completo del estudiante'],
  ['nombres', 'Nombres'],
  ['apellidos', 'Apellidos'],
  ['documento', 'Documento de identidad'],
  ['foto_img', 'Foto del estudiante (si tiene)'],
  ['foto_url', 'Dirección de la foto del estudiante'],
  ['grado', 'Grupo / grado'],
  ['jornada', 'Jornada'],
  ['docente', 'Director(a) de grupo'],
  ['rector', 'Nombre del rector(a)'],
  ['periodo', 'Nombre del periodo'],
  ['promedio', 'Promedio del periodo'],
  ['desempeno_general', 'Desempeño del promedio (Superior, Alto…)'],
  ['puesto', 'Puesto del estudiante en el grupo'],
  ['total_estudiantes', 'Estudiantes con nota en el grupo'],
  ['fallas', 'Inasistencias'],
  ['observacion', 'Texto de observaciones'],
  ['observacion_bloque', 'Recuadro de observaciones (vacío si no hay)'],
  ['fecha', 'Fecha de hoy'],
  ['datos_estudiante', 'Cuadro con los datos del estudiante, armado con el diseñador (Boletines → Datos del estudiante)'],
  ['tabla_notas', 'Tabla de materias, competencias y notas'],
  ['escala', 'Cuadro con la escala de valoración'],
  ['firmas', 'Líneas de firma'],
  ['firma_izq', 'Rótulo de la firma izquierda'],
  ['firma_der', 'Rótulo de la firma derecha'],
];

export function renderTemplate(html, ctx) {
  return String(html).replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in ctx ? ctx[k] : ''));
}

// ---------------- plantillas incluidas ----------------
const BASE_CSS = `
@page{size:{{hoja}};margin:1.2cm}
*{box-sizing:border-box}
body{font-family:{{fuente}};color:#151515;margin:0;font-size:12px;line-height:1.4}
img.logo{width:84px;height:84px;object-fit:contain}
img.photo{width:78px;height:78px;border-radius:50%;object-fit:cover}
.head{display:flex;align-items:center;gap:16px;margin-bottom:12px}
.head .txt{flex:1;text-align:center}
.head h1{margin:0 0 3px;font-size:17px;text-transform:uppercase;letter-spacing:.2px}
.head p{margin:1px 0;font-size:11px}
table{width:100%;border-collapse:collapse}
th,td{border:1px solid #bdbdbd;padding:6px 8px;vertical-align:top}
th{background:#f0f0f0;text-align:left;font-size:11px}
tr{break-inside:avoid;page-break-inside:avoid}
td.c{text-align:center;vertical-align:middle}
ul{margin:0;padding-left:16px}
.obs{border:1px solid #bdbdbd;border-radius:4px;padding:8px 10px;margin-top:12px;min-height:46px}
.firmas{display:flex;gap:48px;margin-top:64px;break-inside:avoid}
.firmas>div{flex:1;text-align:center;border-top:1px solid #111;padding-top:4px;font-size:11px}
.firmas .nm{display:block;font-weight:bold;margin-bottom:1px;min-height:14px}
.escala{margin-top:12px;font-size:10.5px}
.escala th{text-align:center}
.escala td{text-align:center;width:25%}
.lv.sup{color:#146c34}.lv.alt{color:#1a4f9c}.lv.bas{color:#8a5a00}.lv.baj{color:#a3201a}
.lv{font-weight:bold}
.dg{table-layout:fixed}
.dg td{padding:5px 8px;overflow-wrap:anywhere}
.dg td.k{background:#f3f3f3;font-weight:bold;font-size:11px}
.dg td.ph{text-align:center;vertical-align:middle}
`;

const wrap = (css, body) =>
  `<!DOCTYPE html>\n<html lang="es"><head><meta charset="utf-8"><title>{{estudiante}} · {{periodo}}</title><style>${BASE_CSS}${css}</style></head><body>\n${body}\n</body></html>`;

const T_CLASICO = wrap(
  `.t{text-align:center;margin:10px 0;font-size:16px}
.t2{text-align:center;margin:14px 0 8px;font-size:13px}
.meta td{border:none;padding:3px 6px}
.prom{text-align:right;margin:14px 0 0;font-size:13px}
.notas td.asig{width:24%}`,
  `<div class="head">{{logo_img}}<div class="txt"><h1>{{colegio}}</h1>{{info_html}}</div></div>
<h2 class="t">{{titulo}}</h2>
<!--DATOS--><table class="meta"><tr><td style="width:90px"><b>Estudiante:</b></td><td>{{estudiante}}</td><td rowspan="4" style="text-align:center;width:100px">{{foto_img}}</td></tr>
<tr><td><b>Grado:</b></td><td>{{grado}}</td></tr>
<tr><td><b>Periodo:</b></td><td>{{periodo}} · {{anio}}</td></tr>
<tr><td><b>Jornada:</b></td><td>{{jornada}}</td></tr></table><!--/DATOS-->
<h3 class="t2">Evaluación de competencias</h3>
{{tabla_notas}}
<p class="prom">Promedio general: <b>{{promedio}}</b></p>
{{observacion_bloque}}
{{firmas}}`
);

const T_COLOMBIA = wrap(
  `.band{background:{{color}};color:#fff;text-align:center;font-weight:bold;letter-spacing:.4px;padding:6px;margin-bottom:8px;text-transform:uppercase;font-size:12px}
.grid td{padding:5px 8px}
.grid td.k{background:#f3f3f3;font-weight:bold;width:92px;font-size:11px}
.grid td.ph{width:100px;text-align:center;vertical-align:middle;border-left:1px solid #bdbdbd}
.notas{margin-top:10px}
.notas th{background:{{color}};color:#fff;border-color:{{color}}}
.notas td.asig{width:24%}
.resumen{margin-top:10px}
.resumen td{font-size:13px;padding:7px 10px;background:#f7f7f7}`,
  `<div class="head">{{logo_img}}<div class="txt"><h1>{{colegio}}</h1>{{info_html}}</div></div>
<div class="band">{{titulo}} · {{periodo}} · {{anio}}</div>
<!--DATOS--><table class="grid"><tr><td class="k">Estudiante</td><td colspan="3">{{estudiante}}</td><td class="ph" rowspan="3">{{foto_img}}</td></tr>
<tr><td class="k">Grado</td><td>{{grado}}</td><td class="k">Jornada</td><td>{{jornada}}</td></tr>
<tr><td class="k">Documento</td><td>{{documento}}</td><td class="k">Inasistencias</td><td>{{fallas}}</td></tr></table><!--/DATOS-->
{{tabla_notas}}
<table class="resumen"><tr><td>Promedio del periodo: <b>{{promedio}}</b> · {{desempeno_general}}</td><td style="text-align:right">Puesto: <b>{{puesto}}</b> de {{total_estudiantes}}</td></tr></table>
{{observacion_bloque}}
{{escala}}
{{firmas}}`
);

const T_MODERNO = wrap(
  `body{font-size:12.5px}
.top{background:{{color}};color:#fff;border-radius:10px;padding:14px 18px;display:flex;align-items:center;gap:16px}
.top img.logo{background:#fff;border-radius:8px;padding:4px;width:72px;height:72px}
.top h1{margin:0;font-size:18px;text-transform:uppercase}
.top p{margin:2px 0 0;font-size:10.5px;opacity:.92}
.who{display:flex;align-items:center;gap:14px;margin:16px 0 4px}
.who h2{margin:0;font-size:20px}
.who .sub{color:#555;margin-top:3px}
.chips{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 14px}
.chips span{border:1px solid #cfcfcf;border-radius:99px;padding:3px 11px;font-size:11px}
.chips b{color:{{color}}}
.notas th{background:#fff;color:{{color}};border:none;border-bottom:2px solid {{color}};text-transform:uppercase;font-size:10.5px}
.notas td{border:none;border-bottom:1px solid #e2e2e2}
.notas td.asig{width:24%}
.sum{display:flex;gap:10px;margin-top:12px}
.sum div{flex:1;border:1px solid #d6d6d6;border-radius:8px;padding:8px 12px;text-align:center}
.sum b{display:block;font-size:20px;color:{{color}}}`,
  `<div class="top">{{logo_img}}<div><h1>{{colegio}}</h1>{{info_html}}</div></div>
<!--DATOS--><div class="who">{{foto_img}}<div><h2>{{estudiante}}</h2><div class="sub">{{titulo}} · {{periodo}} · {{anio}}</div></div></div>
<div class="chips"><span>Grado <b>{{grado}}</b></span><span>Jornada <b>{{jornada}}</b></span><span>Inasistencias <b>{{fallas}}</b></span></div><!--/DATOS-->
{{tabla_notas}}
<div class="sum"><div><b>{{promedio}}</b>Promedio</div><div><b>{{desempeno_general}}</b>Desempeño</div><div><b>{{puesto}} / {{total_estudiantes}}</b>Puesto</div></div>
{{observacion_bloque}}
{{escala}}
{{firmas}}`
);

const T_DESCRIPTIVO = wrap(
  `.t{text-align:center;margin:10px 0;font-size:16px}
.meta td{border:none;padding:3px 6px}
.notas{margin-top:10px}
.notas th{background:{{color}};color:#fff;border-color:{{color}}}
.notas td.asig{width:26%}
.final{margin-top:12px;font-size:13px}`,
  `<div class="head">{{logo_img}}<div class="txt"><h1>{{colegio}}</h1>{{info_html}}</div></div>
<h2 class="t">{{titulo}}</h2>
<!--DATOS--><table class="meta"><tr><td style="width:90px"><b>Estudiante:</b></td><td>{{estudiante}}</td><td rowspan="4" style="text-align:center;width:100px">{{foto_img}}</td></tr>
<tr><td><b>Grado:</b></td><td>{{grado}}</td></tr>
<tr><td><b>Periodo:</b></td><td>{{periodo}} · {{anio}}</td></tr>
<tr><td><b>Jornada:</b></td><td>{{jornada}}</td></tr></table><!--/DATOS-->
{{tabla_notas}}
<p class="final">Desempeño general del periodo: <b>{{desempeno_general}}</b></p>
{{observacion_bloque}}
{{escala}}
{{firmas}}`
);

// ---- "Mi boletín": se arma con las opciones del diseñador ----
const FIELD_HTML = {
  grado: '{{grado}}', jornada: '{{jornada}}', documento: '{{documento}}', periodo: '{{periodo}}', fallas: '{{fallas}}',
  puesto: '{{puesto}} de {{total_estudiantes}}', docente: '{{docente}}', estudiante: '{{estudiante}}',
};
export function mioHtml(cfg) {
  const txt = '<div class="txt"><h1>{{colegio}}</h1>{{info_html}}</div>';
  const logo = cfg.logo === 'none' ? '' : '{{logo_img}}';
  const inner = cfg.logo === 'right' ? txt + logo : logo + txt;
  const head = `<div class="head${cfg.logo === 'center' ? ' col' : ''}">${inner}</div>`;
  const top = cfg.band ? `<div class="top">${head}</div>` : head;
  const title = cfg.title === 1 ? '<h2 class="t">{{titulo}} · {{periodo}} · {{anio}}</h2>' : cfg.title === 2 ? '<div class="band">{{titulo}} · {{periodo}} · {{anio}}</div>' : '';
  const rows = infoRows(cfg);
  const photoCell = cfg.photo ? `<td class="ph" rowspan="${rows.length}">{{foto_img}}</td>` : '';
  const grid = rows.map((r, i) => {
    const cells = r[0] === 'estudiante'
      ? `<td class="k">Estudiante</td><td colspan="3">{{estudiante}}</td>`
      : r.length === 2
        ? `<td class="k">${fieldLabel(r[0])}</td><td>${FIELD_HTML[r[0]]}</td><td class="k">${fieldLabel(r[1])}</td><td>${FIELD_HTML[r[1]]}</td>`
        : `<td class="k">${fieldLabel(r[0])}</td><td colspan="3">${FIELD_HTML[r[0]]}</td>`;
    return `<tr>${cells}${i === 0 ? photoCell : ''}</tr>`;
  }).join('');
  const sum = cfg.sum ? '<table class="resumen"><tr><td>Promedio del periodo: <b>{{promedio}}</b> · {{desempeno_general}}</td><td style="text-align:right">Puesto: <b>{{puesto}}</b> de {{total_estudiantes}}</td></tr></table>' : '';
  const headCss = cfg.head === 'color' ? '.notas th{background:{{color}};color:{{tinta}};border-color:{{color}}}'
    : cfg.head === 'blanco' ? '.notas th{background:#fff;color:{{color}};border:none;border-bottom:2px solid {{color}};text-transform:uppercase;font-size:10.5px}.notas td{border:none;border-bottom:1px solid #e2e2e2}'
    : '.notas th{background:#f0f0f0}';
  return wrap(
    `.head.col{flex-direction:column;text-align:center}
.head .txt{text-align:${cfg.text}}
.top{background:{{color}};color:{{tinta}};border-radius:10px;padding:12px 16px;margin-bottom:10px}
.top .head{margin:0}
.top img.logo{background:#fff;border-radius:8px;padding:4px}
.t{text-align:center;margin:8px 0 10px;font-size:15px}
.band{background:{{color}};color:{{tinta}};text-align:center;font-weight:bold;letter-spacing:.4px;padding:6px;margin-bottom:8px;text-transform:uppercase;font-size:12px}
.grid td{padding:5px 8px}
.grid td.k{background:#f3f3f3;font-weight:bold;width:92px;font-size:11px}
.grid td.ph{width:100px;text-align:center;vertical-align:middle}
.grid.plain td{border:none;padding:3px 6px}
.grid.plain td.k{background:none}
.notas{margin-top:10px}
.notas td.asig{width:24%}
${headCss}
.resumen{margin-top:10px}
.resumen td{font-size:13px;padding:7px 10px;background:#f7f7f7}`,
    `${top}\n${title}\n<!--DATOS--><table class="grid${cfg.grid ? '' : ' plain'}">${grid}</table><!--/DATOS-->\n{{tabla_notas}}\n${sum}\n{{observacion_bloque}}\n{{escala}}\n{{firmas}}`
  );
}

export const BUILTIN_TEMPLATES = [
  { id: 'mio', name: 'Mi boletín (lo armas tú)', desc: 'Elige con botones el logo, el título, la tabla y el pie. Sin saber de programación.', tableStyle: 'colombia', html: mioHtml(DEFAULT_MIO), builtin: true },
  { id: 'clasico', name: 'Clásico institucional', desc: 'Encabezado centrado, tabla de materia, competencias y nota.', tableStyle: 'clasico', html: T_CLASICO, builtin: true },
  { id: 'colombia', name: 'Evaluativo Colombia', desc: 'Valoración numérica y desempeño Superior / Alto / Básico / Bajo, puesto, inasistencias y escala.', tableStyle: 'colombia', html: T_COLOMBIA, builtin: true },
  { id: 'moderno', name: 'Moderno con franja de color', desc: 'Franja con el color del colegio y resumen con promedio, desempeño y puesto.', tableStyle: 'colombia', html: T_MODERNO, builtin: true },
  { id: 'descriptivo', name: 'Descriptivo (sin números)', desc: 'Solo desempeños cualitativos. Útil para preescolar y primeros grados.', tableStyle: 'descriptivo', html: T_DESCRIPTIVO, builtin: true },
];

// "Mi boletín" se rearma con las opciones guardadas del colegio
const resolveBuiltin = (state, t) => (t.id === 'mio' ? (() => { const cfg = getMio(state); return { ...t, tableStyle: cfg.table, html: mioHtml(cfg) }; })() : t);
export const allTemplates = (state) => [...BUILTIN_TEMPLATES.map((t) => resolveBuiltin(state, t)), ...(state.templates || [])];
export const currentTemplate = (state) => allTemplates(state).find((t) => t.id === state.templateId) || resolveBuiltin(state, BUILTIN_TEMPLATES.find((t) => t.id === 'clasico'));

export function plainValues(state, student, p) {
  const sch = state.school;
  const sc = state.scale;
  const group = state.groups.find((g) => g.id === student.groupId) || {};
  const avg = studentAvg(state, student.id, student.groupId, p);
  const rk = ranking(state, student.groupId, p);
  const note = state.notes[nkey(student.id, p)] || {};
  const design = getDesign(state);
  return {
    colegio: sch.name, info_lines: String(sch.info || '').split('\n').map((x) => x.trim()).filter(Boolean), titulo: sch.titulo, anio: sch.anio,
    estudiante: fullName(student), nombres: student.first, apellidos: student.last, documento: student.doc || '',
    grado: group.name || '', jornada: group.jornada || '', docente: group.teacher || '', rector: sch.rector || '',
    periodo: state.periods[p] || `Periodo ${p + 1}`, promedio: avg === null ? '—' : fmt(sc, avg), desempeno_general: avg === null ? '' : levelOf(sc, avg),
    puesto: rk.map[student.id] ? String(rk.map[student.id]) : '—', total_estudiantes: String(rk.total),
    fallas: note.fallas || '0', observacion: note.obs || '',
    fecha: new Date().toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }),
    firma_izq: sch.firmaIzq, firma_der: sch.firmaDer, color: design.color, fuente: design.fontDef.css, hoja: design.pageDef.css,
  };
}

// Diseño efectivo: las plantillas de Word traen su propia hoja y márgenes
export function designFor(state, template) {
  const base = getDesign(state);
  if (isDocx(template)) {
    const m = readModel(template);
    const pg = m.page;
    const k = 96 / 72;
    const own = { label: 'Del Word', css: `${pg.w}pt ${pg.h}pt`, w: Math.round(pg.w * k), h: Math.round(pg.h * k), pt: [pg.w, pg.h] };
    const mg = `${pg.mt}pt ${pg.mr}pt ${pg.mb}pt ${pg.ml}pt`;
    return {
      ...base,
      // lo que elijas en Diseño manda; en "Automático" se respeta el Word
      fontDef: base.fontSet ? base.fontDef : FONTS[mapFont(m.font)],
      pageDef: { ...(base.pageSet ? base.pageDef : own), margin: mg },
    };
  }
  // HTML propio: si eliges una letra en Diseño, se impone sobre la del HTML
  if (template && !template.builtin && base.fontSet) return { ...base, fontForce: base.fontDef.css };
  return base;
}

const DX_CSS = `.dx{width:100%;border-collapse:collapse;table-layout:fixed}.dx>tbody>tr>td{border:0;padding:2pt 4pt;vertical-align:top}.dx.b>tbody>tr>td{border:1px solid #444}.dxp{margin:0;line-height:1.15;overflow-wrap:anywhere}`;

function dxRun(r, ctx, state, student) {
  if (r.br) return '<br>';
  if (r.img) return `<img src="${r.img}" alt="" style="width:${r.w}pt;height:${r.h}pt;vertical-align:middle">`;
  if (r.ref === 'logo') return state.school.logo ? `<img src="${state.school.logo}" alt="" style="width:${r.w}pt;height:${r.h}pt;object-fit:contain;vertical-align:middle">` : '';
  if (r.ref === 'foto') return student.photo ? `<img src="${student.photo}" alt="" style="width:${r.w}pt;height:${r.h}pt;border-radius:50%;object-fit:cover;vertical-align:middle">` : '';
  const st = [];
  if (r.b) st.push('font-weight:bold');
  if (r.i) st.push('font-style:italic');
  if (r.u) st.push('text-decoration:underline');
  if (r.sz) st.push(`font-size:${r.sz}pt`);
  if (r.color) st.push(`color:${r.color}`);
  if (r.font) st.push(`font-family:${FONTS[mapFont(r.font)].css}`);
  if (r.caps) st.push('text-transform:uppercase');
  return `<span style="${st.join(';')}">${esc(r.text)}</span>`;
}

function dxBlock(b, model, ctx, state, student) {
  if (b.t === 'p') {
    const inner = b.runs.map((r) => dxRun(r, ctx, state, student)).join('');
    const size = b.size || model.size || 11;
    const st = `text-align:${b.align};margin:${b.before || 0}pt 0 ${b.after || 0}pt ${b.ind || 0}pt;font-size:${size}pt`;
    return `<p class="dxp" style="${st}">${b.list ? '• ' : ''}${inner || '&nbsp;'}</p>`;
  }
  if (b.t === 'table') {
    const total = b.widths.reduce((a, x) => a + x, 0) || 1;
    const cols = b.widths.length ? `<colgroup>${b.widths.map((w) => `<col style="width:${((w / total) * 100).toFixed(2)}%">`).join('')}</colgroup>` : '';
    const rows = b.rows.map((r) => `<tr>${r.cells.filter((c) => !c.skip).map((c) => `<td${c.colSpan > 1 ? ` colspan="${c.colSpan}"` : ''}${c.rowSpan > 1 ? ` rowspan="${c.rowSpan}"` : ''}${c.fill ? ` style="background:${c.fill}"` : ''}>${c.blocks.map((x) => dxBlock(x, model, ctx, state, student)).join('')}</td>`).join('')}</tr>`).join('');
    return `<table class="dx${b.borders ? ' b' : ''}">${cols}<tbody>${rows}</tbody></table>`;
  }
  if (b.t === 'datos_estudiante') return ctx.datos_estudiante;
  if (b.t === 'tabla_notas') return ctx.tabla_notas;
  if (b.t === 'escala') return ctx.escala;
  if (b.t === 'firmas') return ctx.firmas;
  if (b.t === 'observacion_bloque') return ctx.observacion_bloque;
  return '';
}

function docxToHtml(state, student, p, template) {
  const model = getDesign(state).fontSet ? withoutFonts(readModel(template)) : readModel(template);
  const expanded = expandBlocks(model.blocks, plainValues(state, student, p));
    const blocks = getLayout(state).rows ? injectDatos(expanded) : expanded;
  const ctx = buildContext(state, student, p, template.tableStyle);
  const css = renderTemplate(BASE_CSS, ctx) + DX_CSS;
  const dsg = getDesign(state);
  const font = (dsg.fontSet ? dsg.fontDef : FONTS[mapFont(model.font)]).css;
  return `<!DOCTYPE html>\n<html lang="es"><head><meta charset="utf-8"><title>${ctx.estudiante} · ${ctx.periodo}</title><style>${css}body{font-family:${font};font-size:${model.size || 11}pt}</style></head><body>\n${blocks.map((b) => dxBlock(b, model, ctx, state, student)).join('')}\n</body></html>`;
}

export function renderBulletin(state, student, p, template) {
  if (isDocx(template)) return docxToHtml(state, student, p, template);
  const ctx = buildContext(state, student, p, template.tableStyle);
  let html = template.html;
  if (template.builtin && getLayout(state).rows) {
    const title = template.id === 'moderno' ? '<div class="sub" style="margin:14px 0 8px;color:#555">{{titulo}} · {{periodo}} · {{anio}}</div>' : '';
    html = html.replace(/<!--DATOS-->[\s\S]*?<!--\/DATOS-->/, `${title}{{datos_foto}}`);
  }
  // Plantilla propia (HTML) sin el marcador: el cuadro se pone justo encima de la tabla de notas
  if (!template.builtin && getLayout(state).rows && !/\{\{\s*datos[ _-]?estudiante\s*\}\}/i.test(html)) {
    html = /\{\{\s*tabla[ _-]?notas\s*\}\}/i.test(html) ? html.replace(/\{\{\s*tabla[ _-]?notas\s*\}\}/i, '{{datos_estudiante}}$&') : html;
  }
  return renderTemplate(html, ctx);
}

// ---------------- armar documento (uno o varios boletines) ----------------
function sanitize(doc) {
  doc.querySelectorAll('script,iframe,object,embed').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((n) => {
    [...n.attributes].forEach((a) => {
      if (a.name.toLowerCase().startsWith('on')) n.removeAttribute(a.name);
    });
  });
}

const TOOLBAR = `<div class="noprint" style="position:sticky;top:0;z-index:9;background:#111;color:#fff;padding:10px 14px;display:flex;gap:12px;align-items:center;font:14px system-ui,sans-serif"><button onclick="window.print()" style="font:600 15px system-ui;padding:10px 16px;border:0;border-radius:8px;background:#fff;color:#111;cursor:pointer">Imprimir / Guardar PDF</button><span style="opacity:.8">En el celular elige “Guardar como PDF” en el diálogo de impresión.</span></div>`;

export function composeDocument(htmls, { preview = false, toolbar = false, design = null } = {}) {
  const docs = htmls.map((h) => new DOMParser().parseFromString(h.replace(/<!--[\s\S]*?-->/g, ''), 'text/html'));
  docs.forEach(sanitize);
  const head = docs[0].head.innerHTML;
  const sections = docs.map((d) => `<section class="boletin-page">${d.body.innerHTML}</section>`).join('');
  const mg = (design && design.pageDef.margin) || '1.2cm';
  const pageCss = design ? `@page{size:${design.pageDef.css};margin:${mg}}` : '';
  const maxW = design ? design.pageDef.w : 816;
  const force = design && design.fontForce ? `html body,html body *{font-family:${design.fontForce}!important}` : '';
  const extra = `<style>*{-webkit-print-color-adjust:exact;print-color-adjust:exact}${force}${pageCss}.boletin-page{break-after:page;page-break-after:always}.boletin-page:last-child{break-after:auto;page-break-after:auto}${
    preview ? `html{background:#fff}body{padding:${mg}}` : `@media screen{body{max-width:${maxW}px;margin:0 auto;padding:${mg}}}`
  }@media print{.noprint{display:none!important}body{padding:0!important;max-width:none!important}}</style>`;
  return `<!DOCTYPE html><html lang="es"><head>${head}${extra}</head><body>${toolbar ? TOOLBAR : ''}${sections}</body></html>`;
}

export function openForPrint(html) {
  const w = window.open('', '_blank');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
    if (window.matchMedia('(pointer:fine)').matches) w.onload = () => setTimeout(() => w.print(), 300);
    return true;
  }
  // Respaldo: imprimir desde un iframe oculto
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  f.setAttribute('sandbox', 'allow-same-origin allow-modals');
  f.onload = () => setTimeout(() => {
    try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { /* nada */ }
    setTimeout(() => f.remove(), 60000);
  }, 300);
  document.body.appendChild(f);
  f.srcdoc = html.replace(/<div class="noprint"[\s\S]*?<\/div>/, '');
  return true;
}

export const SAMPLE_TEMPLATE_FILE = () => {
  const t = BUILTIN_TEMPLATES.find((b) => b.id === 'colombia').html;
  return `<!-- PLANTILLA DE BOLETÍN
Edita el diseño como quieras (HTML y CSS normales). Donde necesites datos escribe un marcador entre llaves dobles, por ejemplo {{estudiante}}.

Marcadores disponibles:
${PLACEHOLDERS.map(([k, d]) => `  {{${k}}} — ${d}`).join('\n')}
-->
${t}`;
};
