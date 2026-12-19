// Diseñador sencillo de los datos del estudiante.
// El docente arma filas; cada fila tiene 1 a 4 divisiones y en cada división elige un dato.
// Se guarda en state.design.b (columna schools.design) y trabaja sobre la plantilla elegida.
export const FIELDS = [
  ['estudiante', 'Nombre del estudiante'], ['grado', 'Grado'], ['jornada', 'Jornada'], ['documento', 'Documento'],
  ['periodo', 'Periodo'], ['fallas', 'Inasistencias'], ['puesto', 'Puesto'], ['docente', 'Director(a) de grupo'],
  ['promedio', 'Promedio'], ['desempeno', 'Desempeño'],
];
export const MAX_ROWS = 8;
export const MAX_DIV = 4;
export const DEFAULT_ROWS = [['estudiante'], ['grado', 'jornada'], ['documento', 'fallas']];

const KEYS = FIELDS.map(([k]) => k);
const flag = (v) => (v === 0 || v === 1 ? v : 1);

export function getLayout(state) {
  const b = (state && state.design && state.design.b) || {};
  let rows = null;
  if (Array.isArray(b.rows)) {
    rows = b.rows
      .filter(Array.isArray)
      .map((r) => r.filter((k) => KEYS.includes(k)).slice(0, MAX_DIV))
      .filter((r) => r.length)
      .slice(0, MAX_ROWS);
    if (!rows.length) rows = null;
  }
  return { rows, photo: flag(b.photo), obs: flag(b.obs), esc: flag(b.esc), sig: flag(b.sig) };
}

export const rowsOf = (cfg) => cfg.rows || DEFAULT_ROWS;
export const fieldLabel = (k) => (FIELDS.find(([x]) => x === k) || [k, k])[1];
// Etiqueta corta para el cuadro del boletín
export const shortLabel = (k) => ({ estudiante: 'Estudiante', docente: 'Director(a)' }[k] || fieldLabel(k));
// Ancho (en 12 unidades) de la etiqueta y del valor según cuántas divisiones tiene la fila
export const UNITS = { 1: [2, 10], 2: [2, 4], 3: [1, 3], 4: [1, 2] };
