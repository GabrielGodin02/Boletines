import React, { useState } from 'react';
import { useStore, activeGroup, uid } from '../store';
import { Empty, Field, Sheet, IconPlus, IconUp, IconDown, IconCopy, useUI } from '../ui';
import { compList } from '../lib/templates';

function SubjectCard({ sub, index, count, p, limited }) {
  const { state, update } = useStore();
  const { confirm, toast } = useUI();
  const [open, setOpen] = useState(false);
  const comps = compList(sub.comp && sub.comp[p]);

  const patch = (fn) => update((s) => ({ ...s, subjects: s.subjects.map((x) => (x.id === sub.id ? fn(x) : x)) }));
  const move = (d) =>
    update((s) => {
      const mine = s.subjects.filter((x) => x.groupId === sub.groupId);
      const others = s.subjects.filter((x) => x.groupId !== sub.groupId);
      const j = index + d;
      if (j < 0 || j >= mine.length) return s;
      [mine[index], mine[j]] = [mine[j], mine[index]];
      return { ...s, subjects: [...others, ...mine] };
    });
  const copyPrev = () => {
    const prev = p > 0 ? (sub.comp && sub.comp[p - 1]) || '' : '';
    if (!prev) return toast('El periodo anterior no tiene competencias');
    patch((x) => ({ ...x, comp: { ...x.comp, [p]: prev } }));
    toast('Competencias copiadas');
  };
  const remove = async () => {
    if (!(await confirm({ title: `Eliminar ${sub.name}`, body: 'Se borrarán sus competencias y todas las notas de esta materia.', ok: 'Eliminar', danger: true }))) return;
    update((s) => {
      const grades = {};
      Object.entries(s.grades).forEach(([k, v]) => k.split('|')[1] !== sub.id && (grades[k] = v));
      return { ...s, grades, subjects: s.subjects.filter((x) => x.id !== sub.id) };
    });
  };

  return (
    <section className="card">
      {sub.locked ? (
        <div className="subj-head">
          <div className="grow">
            <div className="name">{sub.name}</div>
            <div className="sub muted">La da otro docente · solo lectura</div>
          </div>
        </div>
      ) : (
      <button className="subj-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <div className="grow">
          <div className="name">{sub.name}</div>
          <div className="sub muted">{comps.length} {comps.length === 1 ? 'competencia' : 'competencias'} en {state.periods[p]}</div>
        </div>
        <span className="muted">{open ? 'Cerrar' : 'Editar'}</span>
      </button>
      )}
      {open && !sub.locked && (
        <div className="subj-body">
          <Field label="Nombre de la materia">
            <input value={sub.name} disabled={limited} onChange={(e) => patch((x) => ({ ...x, name: e.target.value }))} />
          </Field>
          <Field label={`Competencias a evaluar · ${state.periods[p]}`} hint="Escribe una competencia por línea.">
            <textarea
              rows={6}
              value={(sub.comp && sub.comp[p]) || ''}
              onChange={(e) => patch((x) => ({ ...x, comp: { ...x.comp, [p]: e.target.value } }))}
              placeholder={'Ej:\nResuelve problemas con sumas y restas\nInterpreta tablas y gráficas'}
            />
          </Field>
          <div className="toolbar wrap">
            {p > 0 && <button className="btn small" onClick={copyPrev}><IconCopy size={16} /> Copiar del periodo anterior</button>}
            {!limited && <button className="btn small" onClick={() => move(-1)} disabled={index === 0} aria-label="Subir"><IconUp size={16} /></button>}
            {!limited && <button className="btn small" onClick={() => move(1)} disabled={index === count - 1} aria-label="Bajar"><IconDown size={16} /></button>}
            {!limited && <button className="btn small danger ghost" onClick={remove}>Eliminar materia</button>}
          </div>
        </div>
      )}
    </section>
  );
}

function AddSheet({ group, onClose }) {
  const { state, update } = useStore();
  const [names, setNames] = useState('');
  const [from, setFrom] = useState('');
  const others = state.groups.filter((g) => g.id !== group.id && state.subjects.some((s) => s.groupId === g.id));
  const list = names.split('\n').map((x) => x.trim()).filter(Boolean);

  const save = () => {
    if (from) {
      const src = state.subjects.filter((s) => s.groupId === from);
      update((s) => ({ ...s, subjects: [...s.subjects, ...src.map((x) => ({ ...x, id: uid(), groupId: group.id, comp: { ...(x.comp || {}) } }))] }));
    }
    if (list.length) update((s) => ({ ...s, subjects: [...s.subjects, ...list.map((name) => ({ id: uid(), groupId: group.id, name, comp: {} }))] }));
    onClose();
  };

  return (
    <Sheet title="Agregar materias" onClose={onClose} footer={<button className="btn primary" disabled={!list.length && !from} onClick={save}>Agregar</button>}>
      <Field label="Nombre de las materias" hint="Una por línea: puedes escribir varias a la vez.">
        <textarea rows={5} value={names} onChange={(e) => setNames(e.target.value)} placeholder={'Matemáticas\nLengua Castellana\nCiencias Naturales'} autoFocus />
      </Field>
      {others.length > 0 && (
        <Field label="O copiar todas las materias de otro grupo" hint="Se copian también sus competencias.">
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">No copiar</option>
            {others.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </Field>
      )}
    </Sheet>
  );
}

export default function Subjects() {
  const { state } = useStore();
  const g = activeGroup(state);
  const p = state.ui.period;
  const [adding, setAdding] = useState(false);
  if (!g) return <Empty title="Primero crea un grupo">Ve a Estudiantes para crear tu primer grupo.</Empty>;
  const subs = state.subjects.filter((x) => x.groupId === g.id);
  return (
    <>
      <div className="between" style={{ marginBottom: 12 }}>
        <p className="muted" style={{ margin: 0 }}>Competencias de <b>{state.periods[p]}</b></p>
        {!g.limited && <button className="btn primary" onClick={() => setAdding(true)}><IconPlus size={18} /> Materias</button>}
      </div>
      {subs.length === 0 ? (
        <Empty title="Este grupo no tiene materias">{g.limited ? 'El administrador te asignará las materias que das aquí.' : 'Agrega las materias y luego escribe las competencias de cada periodo.'}</Empty>
      ) : (
        subs.map((s, i) => <SubjectCard key={s.id} sub={s} index={i} count={subs.length} p={p} limited={!!g.limited} />)
      )}
      {adding && <AddSheet group={g} onClose={() => setAdding(false)} />}
    </>
  );
}
