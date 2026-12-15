import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { makeScale, roundTo } from './lib/scale';

export const KEY = 'boletines.v1';
export const uid = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 3) | 8).toString(16);
      });

export const defaultState = () => ({
  version: 1,
  school: {
    name: 'Nombre de tu institución',
    info: 'Resolución de aprobación No. ___\nDANE ___ · NIT ___\nDirección · Ciudad',
    logo: '',
    color: '#0f766e',
    anio: String(new Date().getFullYear()),
    titulo: 'Boletín de Calificaciones',
    rector: '',
    firmaIzq: 'Director(a) de grupo',
    firmaDer: 'Rector(a)',
  },
  design: { font: 'sans', page: 'letter', color: '' },
  scale: makeScale('co5'),
  periods: ['Periodo 1', 'Periodo 2', 'Periodo 3', 'Periodo 4'],
  groups: [], // {id,name,jornada,teacher}
  students: [], // {id,groupId,first,last,doc,photo}
  subjects: [], // {id,groupId,name,comp:{[periodIndex]: "una competencia por línea"}}
  grades: {}, // "studentId|subjectId|periodIndex" -> number
  notes: {}, // "studentId|periodIndex" -> {obs, fallas}
  templates: [], // plantillas propias {id,name,tableStyle,html}
  templateId: 'clasico',
  ui: { groupId: null, period: 0 },
});

function load() {
  const def = defaultState();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return def;
    return mergeState(def, JSON.parse(raw));
  } catch (e) {
    return def;
  }
}

export function mergeState(def, parsed) {
  return {
    ...def,
    ...parsed,
    school: { ...def.school, ...(parsed.school || {}) },
    scale: { ...def.scale, ...(parsed.scale || {}) },
    design: { ...def.design, ...(parsed.design || {}) },
    ui: { ...def.ui, ...(parsed.ui || {}) },
  };
}

const StoreCtx = createContext(null);
export const useStore = () => useContext(StoreCtx);

export function StoreProvider({ children, initial, syncer }) {
  // Modo local: guarda en el dispositivo. Modo nube (syncer): el guardado lo hace el sincronizador.
  const [state, setState] = useState(() => initial || load());
  const [saveError, setSaveError] = useState(false);
  const ref = useRef(state);
  ref.current = state;
  const first = useRef(true);

  const flush = useCallback(() => {
    if (syncer) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(ref.current));
      setSaveError(false);
    } catch (e) {
      setSaveError(true);
    }
  }, [syncer]);

  useEffect(() => {
    if (syncer) {
      if (first.current) { first.current = false; return undefined; }
      syncer.schedule(state);
      return undefined;
    }
    const t = setTimeout(flush, 250);
    return () => clearTimeout(t);
  }, [state, flush, syncer]);

  useEffect(() => {
    if (syncer) return undefined;
    const onHide = () => flush();
    const onVis = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVis);
    return () => { window.removeEventListener('pagehide', onHide); document.removeEventListener('visibilitychange', onVis); };
  }, [flush, syncer]);

  const update = useCallback((fn, { silent = false } = {}) => { if (silent) first.current = true; setState((s) => fn(s)); }, []);
  // reemplaza todo sin que cuente como un cambio del usuario (descarga desde el servidor)
  const replace = useCallback((s, { silent = false } = {}) => { if (silent) first.current = true; setState(s); }, []);

  return <StoreCtx.Provider value={{ state, update, replace, saveError }}>{children}</StoreCtx.Provider>;
}

// ---------- selectores ----------
export const fullName = (s) => `${s.first} ${s.last}`.trim();
export const listName = (s) => (s.last ? `${s.last}, ${s.first}` : s.first);

export const sortStudents = (list) =>
  [...list].sort((a, b) => `${a.last} ${a.first}`.localeCompare(`${b.last} ${b.first}`, 'es', { sensitivity: 'base' }));

export const gkey = (sid, subId, p) => `${sid}|${subId}|${p}`;
export const nkey = (sid, p) => `${sid}|${p}`;

export function studentAvg(s, studentId, groupId, p) {
  const vals = s.subjects
    .filter((x) => x.groupId === groupId)
    .map((x) => s.grades[gkey(studentId, x.id, p)])
    .filter((v) => typeof v === 'number');
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

export function ranking(s, groupId, p) {
  const rows = s.students
    .filter((x) => x.groupId === groupId)
    .map((st) => ({ id: st.id, avg: studentAvg(s, st.id, groupId, p) }))
    .filter((r) => r.avg !== null)
    .map((r) => ({ ...r, r: roundTo(s.scale, r.avg) }))
    .sort((a, b) => b.r - a.r);
  const map = {};
  rows.forEach((r, i) => {
    r.rank = i > 0 && rows[i - 1].r === r.r ? rows[i - 1].rank : i + 1;
    map[r.id] = r.rank;
  });
  return { map, total: rows.length };
}

export function activeGroup(state) {
  return state.groups.find((g) => g.id === state.ui.groupId) || state.groups[0] || null;
}

// ---------- datos de ejemplo ----------
export function demoState(base) {
  const gid = uid();
  const names = [
    ['Valentina', 'Gómez Pérez'], ['Santiago', 'Rodríguez Mejía'], ['Camila', 'Fernández Ruiz'],
    ['Mateo', 'Herrera Díaz'], ['Sofía', 'Martínez Castro'], ['Samuel', 'Ortiz Vargas'],
    ['Isabella', 'Torres Peña'], ['Emmanuel', 'Mendoza Ríos'],
  ];
  const students = names.map(([first, last]) => ({ id: uid(), groupId: gid, first, last, doc: '', photo: '' }));
  const defs = [
    ['Matemáticas', ['Resuelve problemas con las cuatro operaciones', 'Interpreta datos en tablas y gráficas', 'Razona de forma lógica']],
    ['Lengua Castellana', ['Comprende textos narrativos', 'Produce textos cortos con coherencia', 'Participa en conversaciones']],
    ['Ciencias Naturales', ['Explica los ciclos de los seres vivos', 'Formula preguntas y observa fenómenos']],
    ['Ciencias Sociales', ['Reconoce su entorno y su historia', 'Practica normas de convivencia']],
    ['Inglés', ['Comprende y usa vocabulario básico', 'Pronuncia frases sencillas']],
  ];
  const subjects = defs.map(([name, comps]) => ({ id: uid(), groupId: gid, name, comp: { 0: comps.join('\n') } }));
  const grades = {};
  students.forEach((st, i) => {
    subjects.forEach((sub, j) => {
      const v = 3 + ((i * 7 + j * 5) % 21) / 10; // 3.0 – 5.0
      grades[gkey(st.id, sub.id, 0)] = Math.min(5, Number(v.toFixed(1)));
    });
  });
  const notes = {};
  notes[nkey(students[0].id, 0)] = { fallas: '1', obs: 'Valentina muestra un excelente desempeño y gran compromiso con sus tareas. Se recomienda seguir fortaleciendo la lectura en casa.' };
  return {
    ...base,
    school: { ...base.school, name: base.school.name === defaultState().school.name ? 'Colegio de Ejemplo' : base.school.name },
    scale: makeScale('co5'),
    groups: [...base.groups, { id: gid, name: '5° A', jornada: 'Mañana', teacher: 'Profe. Marta Ruiz' }],
    students: [...base.students, ...students],
    subjects: [...base.subjects, ...subjects],
    grades: { ...base.grades, ...grades },
    notes: { ...base.notes, ...notes },
    ui: { groupId: gid, period: 0 },
  };
}
