import { TABLES, ORDER, keyOf, toRows, diffRows, rowsToState, photoPath, logoPath } from './map';

export const BUCKET = 'school-assets';
const PAGE = 1000;

const dataUrlToBlob = async (u) => (await fetch(u)).blob();
const blobToDataUrl = (b) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(b);
  });
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function pageAll(factory) {
  let out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await factory().range(from, from + PAGE - 1);
    if (error) throw error;
    out = out.concat(data);
    if (data.length < PAGE) return out;
  }
}

// Descarga todo lo que el usuario puede ver de un colegio (RLS filtra por rol y grupos)
export async function loadSchool(sb, schoolId, def, isAdmin = true) {
  const q = (t) => () => sb.from(t).select('*').eq('school_id', schoolId).order(t === 'subjects' ? 'position' : 'created_at', { ascending: true, nullsFirst: false });
  const qk = (t) => () => sb.from(t).select('*').eq('school_id', schoolId);
  const { data: school, error } = await sb.from('schools').select('*').eq('id', schoolId).single();
  const { data: sess } = await sb.auth.getSession();
  const uid = sess && sess.session ? sess.session.user.id : null;
  if (error) throw error;
  const [groups, students, subjects, competencies, grades, bulletin_notes, templates, subject_teachers, group_teachers] = await Promise.all([
    pageAll(q('groups')), pageAll(q('students')), pageAll(q('subjects')),
    pageAll(qk('competencies')), pageAll(qk('grades')), pageAll(qk('bulletin_notes')), pageAll(q('templates')),
    pageAll(() => sb.from('subject_teachers').select('subject_id,user_id').eq('school_id', schoolId)),
    pageAll(() => sb.from('group_teachers').select('group_id,user_id').eq('school_id', schoolId)),
  ]);
  const state = rowsToState(def, { uid, isAdmin, school, groups, students, subjects, competencies, grades, bulletin_notes, templates, subject_teachers, group_teachers });
  if (school.logo_path) {
    try {
      const { data: blob } = await sb.storage.from(BUCKET).download(school.logo_path);
      if (blob) state.school.logo = await blobToDataUrl(blob);
    } catch (e) { /* el logo se reintenta al actualizar */ }
  }
  return state;
}

// Descarga fotos en segundo plano, por lotes, sin bloquear la pantalla
export function loadPhotos(sb, students, onBatch, isCancelled = () => false) {
  const todo = students.filter((s) => s.photoPath && !s.photo);
  let buffer = {};
  let timer = null;
  const flush = () => { timer = null; const b = buffer; buffer = {}; if (Object.keys(b).length) onBatch(b); };
  let i = 0;
  const worker = async () => {
    while (i < todo.length && !isCancelled()) {
      const s = todo[i++];
      try {
        const { data: blob } = await sb.storage.from(BUCKET).download(s.photoPath);
        if (blob) buffer[s.id] = await blobToDataUrl(blob);
      } catch (e) { /* se omite */ }
      if (!timer) timer = setTimeout(flush, 400);
    }
  };
  return Promise.all([worker(), worker(), worker(), worker()]).then(() => { clearTimeout(timer); flush(); });
}

const isLimit = (e) => e && (e.code === '54000' || /LIMITE_ESTUDIANTES|L[ií]mite de grupos/i.test(e.message || ''));
const isForbidden = (e) => e && (e.code === '42501' || e.status === 403 || /row-level security|permission denied/i.test(e.message || ''));

export function createSyncer({ sb, schoolId, isAdmin, state, onStatus, onForbidden }) {
  let snap = toRows(state, schoolId, isAdmin);
  const photos = {};
  state.students.forEach((s) => { if (s.photo) photos[s.id] = s.photo; });
  let logo = state.school.logo || '';
  const failedPhotos = {};
  let latest = null;
  let timer = null;
  let running = false;
  let retryTimer = null;
  let retries = 0;
  let idle = Promise.resolve();
  let release = () => {};

  const begin = () => { idle = new Promise((r) => { release = r; }); };

  async function push(st) {
    const next = toRows(st, schoolId, isAdmin);
    const { up, del } = diffRows(snap, next);

    if (up.schools) {
      const { id, ...fields } = up.schools[0];
      const { error } = await sb.from('schools').update(fields).eq('id', id);
      if (error) throw error;
      snap.schools = { [id]: up.schools[0] };
    }
    for (const t of ORDER) {
      for (const part of chunks(up[t] || [], 400)) {
        const { error } = await sb.from(t).upsert(part, { onConflict: TABLES[t].pk.join(',') });
        if (error) throw error;
        part.forEach((r) => { (snap[t] || (snap[t] = {}))[keyOf(t, r)] = r; });
      }
    }
    // borrados (hijos antes que padres); lo que se borra en cascada no se pide dos veces
    const gone = (t) => new Set((del[t] || []).map((r) => r.id));
    const gG = gone('groups'), gS = gone('students'), gU = gone('subjects');
    const cascaded = {
      students: (r) => gG.has(r.group_id),
      subjects: (r) => gG.has(r.group_id),
      competencies: (r) => gU.has(r.subject_id),
      grades: (r) => gS.has(r.student_id) || gU.has(r.subject_id),
      bulletin_notes: (r) => gS.has(r.student_id),
    };
    for (const t of [...ORDER].reverse()) {
      const rows = del[t] || [];
      const real = rows.filter((r) => !(cascaded[t] && cascaded[t](r)));
      if (TABLES[t].pk.length === 1) {
        for (const part of chunks(real, 100)) {
          const { error } = await sb.from(t).delete().in('id', part.map((r) => r.id));
          if (error) throw error;
        }
      } else {
        for (const r of real) {
          const match = {};
          TABLES[t].pk.forEach((c) => { match[c] = r[c]; });
          const { error } = await sb.from(t).delete().match(match);
          if (error) throw error;
        }
      }
      rows.forEach((r) => { delete snap[t][keyOf(t, r)]; });
    }
    // archivos: fotos de estudiantes y logo (después de que las filas existan)
    const removed = (del.students || []).map((r) => photoPath(schoolId, r.id));
    if (removed.length) await sb.storage.from(BUCKET).remove(removed).catch(() => {});
    for (const s of st.students) {
      if (s.photo && photos[s.id] !== s.photo && failedPhotos[s.id] !== s.photo) {
        try {
          const blob = await dataUrlToBlob(s.photo);
          const { error } = await sb.storage.from(BUCKET).upload(photoPath(schoolId, s.id), blob, { upsert: true, contentType: blob.type || 'image/jpeg' });
          if (error) throw error;
          photos[s.id] = s.photo;
        } catch (e) { failedPhotos[s.id] = s.photo; onForbidden && onForbidden('No se pudo subir una foto.'); }
      } else if (!s.photo && !s.photoPath && photos[s.id]) {
        await sb.storage.from(BUCKET).remove([photoPath(schoolId, s.id)]).catch(() => {});
        delete photos[s.id];
      }
    }
    if (isAdmin && st.school.logo !== logo) {
      if (st.school.logo) {
        const blob = await dataUrlToBlob(st.school.logo);
        const { error } = await sb.storage.from(BUCKET).upload(logoPath(schoolId), blob, { upsert: true, contentType: blob.type || 'image/webp' });
        if (error) throw error;
      } else {
        await sb.storage.from(BUCKET).remove([logoPath(schoolId)]).catch(() => {});
      }
      logo = st.school.logo;
    }
  }

  async function flush() {
    if (running) return;
    if (!latest) { release(); return; }
    running = true;
    clearTimeout(timer);
    clearTimeout(retryTimer);
    const st = latest;
    try {
      onStatus('saving');
      await push(st);
      retries = 0;
      if (latest !== st) { running = false; return flush(); }
      latest = null;
      onStatus('saved');
      release();
    } catch (e) {
      if (isLimit(e)) {
        latest = null;
        const grp = /grupos/i.test((e && e.message) || '');
        onStatus('error', 'Límite del plan alcanzado.');
        onForbidden && onForbidden(grp ? 'Llegaste al límite de grupos. Se restauraron los datos.' : 'El colegio llegó al límite de estudiantes de su plan. Se restauraron los datos.', true);
        release();
      } else if (isForbidden(e)) {
        latest = null;
        onStatus('error', 'No tienes permiso para guardar ese cambio.');
        onForbidden && onForbidden('No tienes permiso para ese cambio. Se restauraron los datos.', true);
        release();
      } else {
        retries += 1;
        onStatus('offline', e && e.message);
        retryTimer = setTimeout(flush, Math.min(30000, 2000 * retries));
      }
    } finally {
      running = false;
    }
  }

  return {
    schedule(st) {
      if (!latest) begin();
      latest = st;
      onStatus('pending');
      clearTimeout(timer);
      timer = setTimeout(flush, 700);
    },
    flushNow() { clearTimeout(timer); flush(); return idle; },
    hasPending: () => latest !== null,
    // tras descargar datos nuevos del servidor
    reset(st) {
      clearTimeout(timer); clearTimeout(retryTimer);
      latest = null; retries = 0;
      snap = toRows(st, schoolId, isAdmin);
      Object.keys(photos).forEach((k) => delete photos[k]);
      st.students.forEach((s) => { if (s.photo) photos[s.id] = s.photo; });
      logo = st.school.logo || '';
      release();
    },
    notePhotos(map) { Object.assign(photos, map); },
    stop() { clearTimeout(timer); clearTimeout(retryTimer); },
  };
}
