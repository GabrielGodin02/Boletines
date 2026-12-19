import React, { useMemo, useState } from 'react';
import { useStore, activeGroup, sortStudents, listName, gkey } from '../store';
import { fmt, levelOf, levelClass, parseGrade, inRange } from '../lib/scale';
import { compList } from '../lib/templates';
import { Avatar, Empty } from '../ui';

function GradeRow({ student, value, onCommit, sc, readOnly }) {
  const [txt, setTxt] = useState(typeof value === 'number' ? value.toFixed(sc.dec) : '');
  const bad = !inRange(sc, txt);
  const parsed = bad ? undefined : parseGrade(sc, txt);
  const level = levelOf(sc, parsed);

  const onChange = (e) => {
    const v = e.target.value;
    setTxt(v);
    if (inRange(sc, v)) onCommit(parseGrade(sc, v));
  };
  const onBlur = () => {
    if (bad) {
      const clamped = parseGrade(sc, txt);
      setTxt(clamped === undefined ? '' : clamped.toFixed(sc.dec));
      onCommit(clamped);
    } else if (parsed !== undefined) {
      setTxt(parsed.toFixed(sc.dec));
    }
  };
  const onKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const all = [...document.querySelectorAll('input[data-grade]')];
    const i = all.indexOf(e.target);
    if (all[i + 1]) all[i + 1].focus();
    else e.target.blur();
  };

  return (
    <li className="row">
      <Avatar student={student} />
      <div className="grow">
        <div className="name">{listName(student)}</div>
        <div className="sub">
          {level ? <span className={'badge ' + levelClass(level)}>{level}</span> : <span className="muted">Sin nota</span>}
        </div>
      </div>
      <input
        data-grade
        className={'grade-input' + (bad ? ' bad' : '')}
        inputMode="decimal"
        enterKeyHint="next"
        autoComplete="off"
        placeholder="—"
        aria-label={`Nota de ${student.first} ${student.last}`}
        value={txt}
        readOnly={readOnly}
        onChange={onChange}
        onBlur={onBlur}
        onKeyDown={onKey}
        onFocus={(e) => e.target.select()}
      />
    </li>
  );
}

export default function Grades({ go }) {
  const { state, update } = useStore();
  const g = activeGroup(state);
  const p = state.ui.period;
  const sc = state.scale;
  const [subId, setSubId] = useState(null);

  const subs = useMemo(() => state.subjects.filter((x) => x.groupId === g?.id), [state.subjects, g]);
  const sub = subs.find((x) => x.id === subId) || subs[0];
  const studs = useMemo(() => sortStudents(state.students.filter((x) => x.groupId === g?.id)), [state.students, g]);

  if (!g)
    return (
      <Empty title="Aún no tienes grupos">
        Crea tu primer grupo y pega la lista de estudiantes. Puedes moverte por las otras pestañas cuando quieras.
        <br />
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => go('estudiantes')}>Crear un grupo</button>
      </Empty>
    );
  if (!studs.length)
    return (
      <Empty title="Aún no hay estudiantes en este grupo">
        Agrega o pega la lista de tu grupo una sola vez y quedará guardada.
        <br />
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => go('estudiantes')}>Ir a Estudiantes</button>
      </Empty>
    );
  if (!subs.length && g.limited)
    return <Empty title="Aún no tienes materias en este grupo">El administrador te asignará las materias que das en este grupo.</Empty>;
  if (!subs.length)
    return (
      <Empty title="Falta crear las materias">
        Crea las materias del grupo y las competencias que vas a evaluar en cada periodo.
        <br />
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => go('materias')}>Ir a Materias</button>
      </Empty>
    );

  const comps = compList(sub.comp && sub.comp[p]);
  const vals = studs.map((s) => state.grades[gkey(s.id, sub.id, p)]).filter((v) => typeof v === 'number');
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;

  const commit = (studentId, v) =>
    update((s) => {
      const grades = { ...s.grades };
      const k = gkey(studentId, sub.id, p);
      if (v === undefined) delete grades[k];
      else grades[k] = v;
      return { ...s, grades };
    });

  return (
    <>
      <div className="chips-scroll" role="tablist" aria-label="Materias">
        {subs.map((x) => (
          <button key={x.id} role="tab" aria-selected={x.id === sub.id} className={'chip' + (x.id === sub.id ? ' on' : '')} onClick={() => setSubId(x.id)}>
            {x.name}
          </button>
        ))}
      </div>

      <section className="card">
        <details>
          <summary>
            <b>Competencias · {state.periods[p]}</b>
            <span className="muted"> ({comps.length})</span>
          </summary>
          {comps.length ? (
            <ul className="bullets">{comps.map((c, i) => <li key={i}>{c}</li>)}</ul>
          ) : (
            <p className="muted">Aún no definiste competencias para este periodo.</p>
          )}
          {!sub.locked && <button className="btn small" onClick={() => go('materias')}>Editar competencias</button>}
        </details>
      </section>

      {sub.locked && <div className="alert">Esta materia la da otro docente. Puedes ver las notas pero no cambiarlas.</div>}

      <div className="summary-line">
        <span><b>{vals.length}</b> de {studs.length} con nota</span>
        <span>Promedio del grupo: <b>{avg === null ? '—' : fmt(sc, avg)}</b></span>
      </div>

      <ul className="list card flush">
        {studs.map((st) => (
          <GradeRow
            key={`${sub.id}-${p}-${st.id}`}
            student={st}
            sc={sc}
            value={state.grades[gkey(st.id, sub.id, p)]}
            readOnly={!!sub.locked}
            onCommit={(v) => commit(st.id, v)}
          />
        ))}
      </ul>
      <p className="hint center">Escribe la nota y pulsa “Siguiente” para pasar al próximo estudiante. Se guarda sola. Escala {sc.min} a {sc.max}.</p>
    </>
  );
}
