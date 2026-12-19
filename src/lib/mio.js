// Diseñador sencillo del boletín ("Mi boletín"): el docente elige opciones y la app arma el boletín.
// Se guarda dentro de state.design.m (columna schools.design), así que se sincroniza con el colegio.
export const LOGO_POS = [['left', 'A la izquierda'], ['center', 'Arriba, centrado'], ['right', 'A la derecha'], ['none', 'Sin logo']];
export const TEXT_ALIGN = [['center', 'Centrado'], ['left', 'A la izquierda']];
export const TITLE_MODE = [[0, 'Sin título'], [1, 'Texto'], [2, 'Franja de color']];
export const MIO_FIELDS = [
  ['grado', 'Grado'], ['jornada', 'Jornada'], ['documento', 'Documento'], ['periodo', 'Periodo'],
  ['fallas', 'Inasistencias'], ['puesto', 'Puesto'], ['docente', 'Director(a) de grupo'],
];
export const TABLES = [['colombia', 'Con valoración y desempeño'], ['clasico', 'Materia, competencias y nota'], ['descriptivo', 'Solo desempeño (sin número)']];
export const HEADS = [['color', 'Color del colegio'], ['gris', 'Gris suave'], ['blanco', 'Blanco con línea']];

export const DEFAULT_MIO = {
  logo: 'left', text: 'center', band: 0, title: 1, f: ['grado', 'jornada', 'documento', 'fallas'],
  photo: 1, grid: 1, table: 'colombia', head: 'color', sum: 1, obs: 1, esc: 1, sig: 1,
};

const has = (list, v) => list.some(([k]) => k === v);
export function getMio(state) {
  const b = (state && state.design && state.design.m) || {};
  const d = DEFAULT_MIO;
  const flag = (k) => (b[k] === 0 || b[k] === 1 ? b[k] : d[k]);
  return {
    logo: has(LOGO_POS, b.logo) ? b.logo : d.logo,
    text: has(TEXT_ALIGN, b.text) ? b.text : d.text,
    band: flag('band'),
    title: [0, 1, 2].includes(b.title) ? b.title : d.title,
    f: Array.isArray(b.f) ? MIO_FIELDS.map(([k]) => k).filter((k) => b.f.includes(k)) : d.f,
    photo: flag('photo'), grid: flag('grid'),
    table: has(TABLES, b.table) ? b.table : d.table,
    head: has(HEADS, b.head) ? b.head : d.head,
    sum: flag('sum'), obs: flag('obs'), esc: flag('esc'), sig: flag('sig'),
  };
}

// Filas del cuadro de datos: Estudiante arriba y los demás campos de dos en dos
export function infoRows(cfg) {
  const rows = [['estudiante']];
  for (let i = 0; i < cfg.f.length; i += 2) rows.push(cfg.f.slice(i, i + 2));
  return rows;
}
export const fieldLabel = (k) => (k === 'estudiante' ? 'Estudiante' : (MIO_FIELDS.find(([x]) => x === k) || [k, k])[1]);
