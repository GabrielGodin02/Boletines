import React, { useMemo, useState } from 'react';
import { useStore, activeGroup, sortStudents, listName, uid } from '../store';
import { Avatar, Empty, Field, Sheet, IconPlus, IconEdit, useUI } from '../ui';
import { useCloud } from '../cloud/CloudApp';
import { resizeImage } from '../lib/images';

// Separa "Juan Pérez Gómez" o "Pérez Gómez Juan" en nombres / apellidos (formato colombiano)
export function splitName(line, order) {
  if (line.includes(',')) {
    const [a, b] = line.split(',').map((x) => x.trim());
    return { first: b || '', last: a || '' };
  }
  const t = line.trim().split(/\s+/).filter(Boolean);
  if (t.length === 0) return null;
  if (t.length === 1) return { first: t[0], last: '' };
  const nLast = t.length === 2 ? 1 : t.length === 3 ? 2 : 2;
  if (order === 'apellidos') return { last: t.slice(0, nLast).join(' '), first: t.slice(nLast).join(' ') };
  const nFirst = t.length - nLast;
  return { first: t.slice(0, nFirst).join(' '), last: t.slice(nFirst).join(' ') };
}

function GroupSheet({ group, onClose }) {
  const { update } = useStore();
  const { confirm } = useUI();
  const [f, setF] = useState(group || { name: '', jornada: 'Mañana', teacher: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = () => {
    if (!f.name.trim()) return;
    if (group) update((s) => ({ ...s, groups: s.groups.map((g) => (g.id === group.id ? { ...g, ...f, name: f.name.trim() } : g)) }));
    else {
      const id = uid();
      update((s) => ({ ...s, groups: [...s.groups, { ...f, id, own: true, name: f.name.trim() }], ui: { ...s.ui, groupId: id } }));
    }
    onClose();
  };
  const remove = async () => {
    const ok = await confirm({
      title: `Eliminar ${group.name}`,
      body: 'Se borrarán también sus estudiantes, materias y notas. Esta acción no se puede deshacer.',
      ok: 'Eliminar grupo',
      danger: true,
    });
    if (!ok) return;
    update((s) => {
      const ids = new Set(s.students.filter((x) => x.groupId === group.id).map((x) => x.id));
      const subIds = new Set(s.subjects.filter((x) => x.groupId === group.id).map((x) => x.id));
      const grades = {};
      Object.entries(s.grades).forEach(([k, v]) => {
        const [sid, sub] = k.split('|');
        if (!ids.has(sid) && !subIds.has(sub)) grades[k] = v;
      });
      const notes = {};
      Object.entries(s.notes).forEach(([k, v]) => !ids.has(k.split('|')[0]) && (notes[k] = v));
      const groups = s.groups.filter((g) => g.id !== group.id);
      return {
        ...s, groups, grades, notes,
        students: s.students.filter((x) => x.groupId !== group.id),
        subjects: s.subjects.filter((x) => x.groupId !== group.id),
        ui: { ...s.ui, groupId: groups[0]?.id || null },
      };
    });
    onClose();
  };
  return (
    <Sheet
      title={group ? 'Editar grupo' : 'Nuevo grupo'}
      onClose={onClose}
      footer={
        <>
          {group && <button className="btn danger ghost" onClick={remove}>Eliminar</button>}
          <button className="btn primary" onClick={save}>Guardar</button>
        </>
      }
    >
      <Field label="Nombre del grupo o grado"><input value={f.name} onChange={set('name')} placeholder="Ej: 5° A, Transición, Jardín" autoFocus /></Field>
      <Field label="Jornada">
        <select value={f.jornada} onChange={set('jornada')}>
          <option>Mañana</option><option>Tarde</option><option>Única</option><option>Mixta</option><option>Sabatina</option>
        </select>
      </Field>
      <Field label="Director(a) de grupo" hint="Aparece bajo la firma del boletín."><input value={f.teacher} onChange={set('teacher')} placeholder="Nombre del docente" /></Field>
    </Sheet>
  );
}

function StudentSheet({ student, groupId, onClose }) {
  const { update } = useStore();
  const { confirm, toast } = useUI();
  const [f, setF] = useState(student || { first: '', last: '', doc: '', photo: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pick = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { setF({ ...f, photo: await resizeImage(file, { max: 220, square: true, type: 'image/jpeg', quality: 0.82, flatten: true }) }); } catch (err) { /* ignora */ }
  };
  const cloud = useCloud();
  const save = async () => {
    if (!f.first.trim() && !f.last.trim()) return;
    if (!student && cloud) { const why = await cloud.checkStudents(1); if (why) return toast(why); }
    if (student) update((s) => ({ ...s, students: s.students.map((x) => (x.id === student.id ? { ...x, ...f } : x)) }));
    else update((s) => ({ ...s, students: [...s.students, { ...f, id: uid(), groupId }] }));
    onClose();
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Eliminar estudiante', body: `¿Eliminar a ${f.first} ${f.last} y sus notas?`, ok: 'Eliminar', danger: true }))) return;
    update((s) => {
      const grades = {};
      Object.entries(s.grades).forEach(([k, v]) => k.split('|')[0] !== student.id && (grades[k] = v));
      const notes = {};
      Object.entries(s.notes).forEach(([k, v]) => k.split('|')[0] !== student.id && (notes[k] = v));
      return { ...s, grades, notes, students: s.students.filter((x) => x.id !== student.id) };
    });
    onClose();
  };
  return (
    <Sheet
      title={student ? 'Editar estudiante' : 'Nuevo estudiante'}
      onClose={onClose}
      footer={
        <>
          {student && <button className="btn danger ghost" onClick={remove}>Eliminar</button>}
          <button className="btn primary" onClick={save}>Guardar</button>
        </>
      }
    >
      <div className="photo-pick">
        <Avatar student={f} size={72} />
        <label className="btn small">
          {f.photo ? 'Cambiar foto' : 'Agregar foto'}
          <input type="file" accept="image/*" onChange={pick} hidden />
        </label>
        {f.photo && <button className="btn small ghost" onClick={() => setF({ ...f, photo: '', photoPath: '' })}>Quitar</button>}
      </div>
      <Field label="Nombres"><input value={f.first} onChange={set('first')} autoFocus /></Field>
      <Field label="Apellidos"><input value={f.last} onChange={set('last')} /></Field>
      <Field label="Documento (opcional)"><input value={f.doc} onChange={set('doc')} inputMode="numeric" /></Field>
    </Sheet>
  );
}

function PasteSheet({ groupId, onClose }) {
  const { update } = useStore();
  const { toast } = useUI();
  const [text, setText] = useState('');
  const [order, setOrder] = useState('nombres');
  const parsed = useMemo(
    () => text.split('\n').map((l) => l.replace(/^\s*\d+[.)\-\s]+/, '').trim()).filter(Boolean).map((l) => splitName(l, order)).filter(Boolean),
    [text, order]
  );
  const cloud = useCloud();
  const save = async () => {
    if (!parsed.length) return;
    if (cloud) { const why = await cloud.checkStudents(parsed.length); if (why) return toast(why); }
    update((s) => ({ ...s, students: [...s.students, ...parsed.map((p) => ({ ...p, id: uid(), groupId, doc: '', photo: '' }))] }));
    toast(`${parsed.length} estudiantes agregados`);
    onClose();
  };
  return (
    <Sheet
      title="Pegar lista de estudiantes"
      onClose={onClose}
      footer={<button className="btn primary" disabled={!parsed.length} onClick={save}>Agregar {parsed.length || ''} estudiantes</button>}
    >
      <p className="muted">Pega un estudiante por línea (puedes copiarlos de Excel o de un chat). También sirve “Apellidos, Nombres”. Si a alguno le separa mal los nombres de los apellidos, tócalo después en la lista para corregirlo.</p>
      <div className="seg" role="radiogroup" aria-label="Orden del nombre">
        <button className={order === 'nombres' ? 'on' : ''} onClick={() => setOrder('nombres')} role="radio" aria-checked={order === 'nombres'}>Nombres y luego apellidos</button>
        <button className={order === 'apellidos' ? 'on' : ''} onClick={() => setOrder('apellidos')} role="radio" aria-checked={order === 'apellidos'}>Apellidos y luego nombres</button>
      </div>
      <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={order === 'nombres' ? 'Valentina Gómez Pérez\nSantiago Rodríguez Mejía' : 'Gómez Pérez Valentina\nRodríguez Mejía Santiago'} />
      {parsed.length > 0 && (
        <div className="preview-list">
          <b>Vista previa</b>
          {parsed.slice(0, 5).map((p, i) => (
            <div key={i}>{p.first} <span className="muted">·</span> {p.last}</div>
          ))}
          {parsed.length > 5 && <div className="muted">… y {parsed.length - 5} más</div>}
        </div>
      )}
    </Sheet>
  );
}

export default function Students() {
  const { state, update } = useStore();
  const cloud = useCloud();
  const canAdmin = !cloud || cloud.isAdmin;
  const g = activeGroup(state);
  const [sheet, setSheet] = useState(null); // {type, item}
  const [q, setQ] = useState('');

  const studs = useMemo(() => sortStudents(state.students.filter((x) => x.groupId === g?.id)), [state.students, g]);
  const shown = q ? studs.filter((s) => `${s.first} ${s.last}`.toLowerCase().includes(q.toLowerCase())) : studs;

  return (
    <>
      <section className="card">
        <div className="between">
          <div>
            <div className="eyebrow">Grupo activo</div>
            <h2 className="h2">{g ? g.name : 'Sin grupos'}</h2>
            {g && <div className="muted">{g.jornada}{g.teacher ? ` · ${g.teacher}` : ''}</div>}
          </div>
          <div className="stack-end">
            {(canAdmin || (g && g.own)) && g && !g.limited && <button className="btn small" onClick={() => setSheet({ type: 'group', item: g })}><IconEdit size={16} /> Editar</button>}
            <button className="btn small primary" onClick={() => setSheet({ type: 'group' })}><IconPlus size={16} /> Grupo</button>
          </div>
        </div>
      </section>

      {!g ? (
        <Empty title="Crea tu primer grupo">Un grupo es un grado o curso (por ejemplo “3° B”). Dentro guardarás la lista de estudiantes. Si el administrador te compartió grupos, aparecerán aquí.</Empty>
      ) : (
        <>
          {g.limited ? (
            <p className="hint">Eres docente de materia en este grupo: puedes ver la lista y poner tus notas. La lista la administra el director de grupo.</p>
          ) : (
            <div className="toolbar">
              <button className="btn primary" onClick={() => setSheet({ type: 'student' })}><IconPlus size={18} /> Estudiante</button>
              <button className="btn" onClick={() => setSheet({ type: 'paste' })}>Pegar lista</button>
            </div>
          )}
          {studs.length > 6 && <input className="search" type="search" placeholder="Buscar estudiante" value={q} onChange={(e) => setQ(e.target.value)} />}
          {studs.length === 0 ? (
            <Empty title="Este grupo no tiene estudiantes">Usa “Pegar lista” para cargar todo el curso de una vez.</Empty>
          ) : (
            <>
              <p className="summary-line"><span><b>{studs.length}</b> estudiantes</span></p>
              <ul className="list card flush">
                {shown.map((st) => (
                  <li key={st.id}>
                    <button className="row btn-row" disabled={!!g.limited} onClick={() => setSheet({ type: 'student', item: st })}>
                      <Avatar student={st} />
                      <div className="grow"><div className="name">{listName(st)}</div>{st.doc && <div className="sub muted">{st.doc}</div>}</div>
                      {!g.limited && <IconEdit size={18} />}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {sheet?.type === 'group' && <GroupSheet group={sheet.item} onClose={() => setSheet(null)} />}
      {sheet?.type === 'student' && <StudentSheet student={sheet.item} groupId={g.id} onClose={() => setSheet(null)} />}
      {sheet?.type === 'paste' && <PasteSheet groupId={g.id} onClose={() => setSheet(null)} />}
    </>
  );
}
