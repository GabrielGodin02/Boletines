// Traducción pura entre el estado de la app y las filas de la base de datos (sin red, fácil de probar).
// Tablas y llaves primarias
export const TABLES = {
  groups: { pk: ['id'] },
  students: { pk: ['id'] },
  subjects: { pk: ['id'] },
  competencies: { pk: ['subject_id', 'period_index'] },
  grades: { pk: ['student_id', 'subject_id', 'period_index'] },
  bulletin_notes: { pk: ['student_id', 'period_index'] },
  templates: { pk: ['id'] },
};
// Orden seguro para insertar (padres primero). Para borrar se usa el inverso.
export const ORDER = ['groups', 'students', 'subjects', 'competencies', 'grades', 'bulletin_notes', 'templates'];
const ADMIN_ONLY = new Set(['templates']);

export const keyOf = (t, row) => TABLES[t].pk.map((c) => row[c]).join('|');
export const photoPath = (schoolId, studentId) => `${schoolId}/students/${studentId}.jpg`;
export const logoPath = (schoolId) => `${schoolId}/logo.webp`;

const put = (obj, t, row) => {
  (obj[t] || (obj[t] = {}))[keyOf(t, row)] = row;
};

// Estado de la app -> filas. Un docente (no admin) solo escribe lo que las políticas RLS le permiten.
export function toRows(state, schoolId, isAdmin) {
  const R = {};
  ORDER.forEach((t) => { if (isAdmin || !ADMIN_ONLY.has(t)) R[t] = {}; });
  const sch = state.school;
  if (isAdmin) {
    R.schools = {
      [schoolId]: {
        id: schoolId,
        name: sch.name,
        info: sch.info,
        color: sch.color,
        anio: sch.anio,
        titulo: sch.titulo,
        rector: sch.rector,
        firma_izq: sch.firmaIzq,
        firma_der: sch.firmaDer,
        scale: state.scale,
        periods: state.periods,
        template_id: state.templateId,
        design: state.design || {},
        logo_path: sch.logo ? logoPath(schoolId) : sch.logoPath || null,
      },
    };
    (state.templates || []).forEach((t) =>
      put(R, 'templates', { id: t.id, school_id: schoolId, name: t.name, table_style: t.tableStyle, html: t.html })
    );
  }
  // Admin: todos los grupos. Docente: solo los que creó él (los demás son de lectura/trabajo, no se reescriben).
  state.groups.forEach((g) => {
    if (isAdmin || g.own)
      put(R, 'groups', { id: g.id, school_id: schoolId, name: g.name, jornada: g.jornada || '', teacher_name: g.teacher || '' });
  });
  const groupIds = new Set(state.groups.map((g) => g.id));
  const students = state.students.filter((s) => groupIds.has(s.groupId));
  const studentIds = new Set(students.map((s) => s.id));
  students.forEach((s) =>
    put(R, 'students', {
      id: s.id,
      school_id: schoolId,
      group_id: s.groupId,
      first_name: s.first || '',
      last_name: s.last || '',
      doc: s.doc || '',
      photo_path: s.photo ? photoPath(schoolId, s.id) : s.photoPath || null,
    })
  );
  const perGroup = {};
  const subjects = state.subjects.filter((s) => groupIds.has(s.groupId));
  const subjectIds = new Set(subjects.map((s) => s.id));
  subjects.forEach((s) => {
    const pos = perGroup[s.groupId] || 0;
    perGroup[s.groupId] = pos + 1;
    put(R, 'subjects', { id: s.id, school_id: schoolId, group_id: s.groupId, name: s.name, position: pos });
    Object.entries(s.comp || {}).forEach(([p, body]) => {
      if (String(body || '').trim()) put(R, 'competencies', { subject_id: s.id, school_id: schoolId, period_index: Number(p), body });
    });
  });
  Object.entries(state.grades).forEach(([k, v]) => {
    const [sid, sub, p] = k.split('|');
    if (studentIds.has(sid) && subjectIds.has(sub) && typeof v === 'number')
      put(R, 'grades', { student_id: sid, subject_id: sub, school_id: schoolId, period_index: Number(p), value: v });
  });
  Object.entries(state.notes).forEach(([k, n]) => {
    const [sid, p] = k.split('|');
    const fallas = Math.max(0, Math.min(999, parseInt(n.fallas, 10) || 0));
    const obs = String(n.obs || '');
    if (studentIds.has(sid) && (obs.trim() || fallas > 0))
      put(R, 'bulletin_notes', { student_id: sid, school_id: schoolId, period_index: Number(p), obs, fallas });
  });
  return R;
}

// Diferencias entre dos fotos de filas: qué insertar/actualizar y qué borrar
export function diffRows(prev, next) {
  const up = {};
  const del = {};
  const tables = ['schools', ...ORDER];
  tables.forEach((t) => {
    const a = prev[t] || {};
    const b = next[t];
    if (!b) return; // tabla que este rol no sincroniza
    Object.keys(b).forEach((k) => {
      if (!a[k] || JSON.stringify(a[k]) !== JSON.stringify(b[k])) (up[t] || (up[t] = [])).push(b[k]);
    });
    Object.keys(a).forEach((k) => {
      if (!(k in b)) (del[t] || (del[t] = [])).push(a[k]);
    });
  });
  return { up, del };
}

// Filas de la base -> estado de la app
export function rowsToState(def, d) {
  const s = d.school;
  const state = {
    ...def,
    school: {
      ...def.school,
      name: s.name,
      info: s.info || '',
      color: s.color,
      anio: s.anio,
      titulo: s.titulo,
      rector: s.rector || '',
      firmaIzq: s.firma_izq,
      firmaDer: s.firma_der,
      logo: '',
      logoPath: s.logo_path || '',
    },
    scale: { ...def.scale, ...(s.scale || {}) },
    periods: Array.isArray(s.periods) && s.periods.length ? s.periods : def.periods,
    templateId: s.template_id || 'clasico',
    design: { ...def.design, ...(s.design || {}) },
    groups: d.groups.map((g) => {
      const own = Boolean(d.uid) && g.created_by === d.uid;
      // limited: es docente de materia en ese grupo pero no lo dirige ni lo creó (no toca estudiantes, materias ni observaciones)
      const directed = (d.group_teachers || []).some((r) => r.group_id === g.id && r.user_id === d.uid);
      return { id: g.id, name: g.name, jornada: g.jornada, teacher: g.teacher_name, own, ...(d.isAdmin === false && !own && !directed ? { limited: true } : {}) };
    }),
    students: d.students.map((x) => ({
      id: x.id, groupId: x.group_id, first: x.first_name, last: x.last_name, doc: x.doc || '', photo: '', photoPath: x.photo_path || '',
    })),
    subjects: [],
    grades: {},
    notes: {},
    templates: d.templates.map((t) => ({ id: t.id, name: t.name, tableStyle: t.table_style, html: t.html })),
  };
  const subs = [...d.subjects].sort((a, b) => a.position - b.position);
  const byId = {};
  subs.forEach((r) => {
    // locked: la materia la da otro docente; se ve pero no se edita
    const assigned = (d.subject_teachers || []).filter((x) => x.subject_id === r.id);
    const locked = d.isAdmin === false && assigned.length > 0 && !assigned.some((x) => x.user_id === d.uid);
    byId[r.id] = { id: r.id, groupId: r.group_id, name: r.name, comp: {}, ...(locked ? { locked: true } : {}) };
    state.subjects.push(byId[r.id]);
  });
  d.competencies.forEach((c) => {
    if (byId[c.subject_id]) byId[c.subject_id].comp[c.period_index] = c.body;
  });
  d.grades.forEach((g) => { state.grades[`${g.student_id}|${g.subject_id}|${g.period_index}`] = Number(g.value); });
  d.bulletin_notes.forEach((n) => { state.notes[`${n.student_id}|${n.period_index}`] = { obs: n.obs || '', fallas: n.fallas ? String(n.fallas) : '' }; });
  return state;
}

// Para importar datos locales (ids cortos) a la nube (uuid)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function remapIds(state, newId) {
  const m = {};
  const id = (x) => (UUID.test(x) ? x : m[x] || (m[x] = newId()));
  const out = { ...state };
  out.groups = state.groups.map((g) => ({ ...g, id: id(g.id) }));
  out.students = state.students.map((s) => ({ ...s, id: id(s.id), groupId: id(s.groupId), photoPath: '' }));
  out.subjects = state.subjects.map((s) => ({ ...s, id: id(s.id), groupId: id(s.groupId) }));
  out.templates = (state.templates || []).map((t) => ({ ...t, id: id(t.id) }));
  out.templateId = (state.templates || []).some((t) => t.id === state.templateId) ? id(state.templateId) : state.templateId;
  out.grades = {};
  Object.entries(state.grades).forEach(([k, v]) => {
    const [a, b, p] = k.split('|');
    out.grades[`${id(a)}|${id(b)}|${p}`] = v;
  });
  out.notes = {};
  Object.entries(state.notes).forEach(([k, v]) => {
    const [a, p] = k.split('|');
    out.notes[`${id(a)}|${p}`] = v;
  });
  out.ui = { groupId: state.ui.groupId ? id(state.ui.groupId) : null, period: state.ui.period };
  return out;
}
