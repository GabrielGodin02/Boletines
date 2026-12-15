import React, { useEffect, useState } from 'react';
import { StoreProvider, useStore, activeGroup, demoState } from './store';
import { cloudEnabled } from './lib/supabase';
import CloudRoot, { useCloud } from './cloud/CloudApp';
import { UIProvider, IconNotas, IconEstudiantes, IconMaterias, IconBoletin, IconColegio, Empty, useUI } from './ui';
import Grades from './screens/Grades';
import Students from './screens/Students';
import Subjects from './screens/Subjects';
import Bulletins from './screens/Bulletins';
import Settings from './screens/Settings';

const TABS = [
  ['notas', 'Notas', IconNotas, 'Ingresar notas'],
  ['estudiantes', 'Estudiantes', IconEstudiantes, 'Estudiantes'],
  ['materias', 'Materias', IconMaterias, 'Materias y competencias'],
  ['boletines', 'Boletines', IconBoletin, 'Boletines'],
  ['colegio', 'Colegio', IconColegio, 'Mi colegio y ajustes'],
];

function readableInk(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111' : '#fff';
}

function ContextBar({ showPeriod }) {
  const { state, update } = useStore();
  const g = activeGroup(state);
  if (!state.groups.length) return null;
  return (
    <div className="ctx">
      <label className="ctx-item">
        <span>Grupo</span>
        <select value={g?.id || ''} onChange={(e) => update((s) => ({ ...s, ui: { ...s.ui, groupId: e.target.value } }))}>
          {state.groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      {showPeriod && (
        <label className="ctx-item">
          <span>Periodo</span>
          <select value={state.ui.period} onChange={(e) => update((s) => ({ ...s, ui: { ...s.ui, period: Number(e.target.value) } }))}>
            {state.periods.map((n, i) => <option key={i} value={i}>{n}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

function Welcome({ go, onSkip }) {
  const { state, update } = useStore();
  const { toast } = useUI();
  const cloud = useCloud();
  const named = state.school.name !== 'Nombre de tu institución';
  const hasGroups = state.groups.length > 0;
  const hasSubjects = state.subjects.length > 0;
  const hasGrades = Object.keys(state.grades).length > 0;
  if (cloud && !cloud.isAdmin)
    return (
      <section className="card hero">
        <h2 className="h2">Aún no tienes grupos asignados</h2>
        <p>Pídele al administrador de tu colegio que te asigne tus grupos. Cuando lo haga, aparecerán aquí al actualizar.</p>
        <div className="toolbar"><button className="btn primary" onClick={() => cloud.pull().catch(() => {})}>Actualizar</button></div>
      </section>
    );
  return (
    <>
      <section className="card hero">
        <h2 className="h2">Bienvenido</h2>
        <p>Deja listo tu colegio una sola vez y después solo llenas las notas de cada periodo.</p>
        <ol className="steps">
          <li className={named ? 'done' : ''}><button onClick={() => go('colegio')}>Pon el nombre y el logo de tu institución</button></li>
          <li className={hasGroups ? 'done' : ''}><button onClick={() => go('estudiantes')}>Crea un grupo y pega la lista de estudiantes</button></li>
          <li className={hasSubjects ? 'done' : ''}><button onClick={() => go('materias')}>Agrega las materias y sus competencias por periodo</button></li>
          <li className={hasGrades ? 'done' : ''}><button onClick={() => go('notas')}>Ingresa las notas y genera los boletines</button></li>
        </ol>
        <p className="hint">Puedes seguir los pasos en orden o moverte libremente por las pestañas de abajo.</p>
        <div className="toolbar wrap">
          <button className="btn primary" onClick={() => go(named ? 'estudiantes' : 'colegio')}>{named ? 'Crear mi primer grupo' : 'Empezar'}</button>
          <button className="btn ghost" onClick={onSkip}>Omitir guía</button>
          {!cloud && <button className="btn" onClick={() => { update((s) => demoState(s)); toast('Datos de ejemplo cargados'); }}>Ver con datos de ejemplo</button>}
        </div>
      </section>
    </>
  );
}

const STATUS = { saved: 'Guardado', pending: 'Cambios sin guardar…', saving: 'Guardando…', offline: 'Sin conexión, reintentando…', error: 'No se pudo guardar' };

function Shell() {
  const { state } = useStore();
  const cloud = useCloud();
  const [tab, setTab] = useState('notas');
  const guideKey = 'boletines.guide.' + (cloud ? cloud.schoolId : 'local');
  const [skipGuide, setSkipGuide] = useState(() => { try { return localStorage.getItem(guideKey) === '1'; } catch (e) { return false; } });
  const skip = () => { setSkipGuide(true); try { localStorage.setItem(guideKey, '1'); } catch (e) { /* nada */ } };
  const sch = state.school;

  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty('--accent', sch.color);
    r.setProperty('--accent-ink', readableInk(sch.color));
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', sch.color);
  }, [sch.color]);

  const hasGroups = state.groups.length > 0;
  // La guía solo ocupa la pestaña de inicio (Notas) y se puede omitir; las demás pestañas siempre se pueden abrir
  const needsWelcome = !hasGroups && tab === 'notas' && !skipGuide;
  const cur = TABS.find((t) => t[0] === tab);

  let body;
  if (needsWelcome) body = <Welcome go={setTab} onSkip={skip} />;
  else if (tab === 'notas') body = <Grades go={setTab} />;
  else if (tab === 'estudiantes') body = <Students />;
  else if (tab === 'materias') body = <Subjects />;
  else if (tab === 'boletines') body = <Bulletins />;
  else body = <Settings />;

  return (
    <div className="app">
      <header className="topbar">
        {sch.logo ? <img className="top-logo" src={sch.logo} alt="" /> : <span className="top-logo ph">{(sch.name || 'C')[0]}</span>}
        <div className="grow">
          <div className="school">{sch.name}</div>
          <h1 className="screen-title">{cur[3]}</h1>
        </div>
        {cloud && <span className={'sync ' + cloud.status} role="status">{STATUS[cloud.status] || ''}</span>}
      </header>
      {hasGroups && tab !== 'colegio' && <ContextBar showPeriod={tab !== 'estudiantes'} />}
      <main>{body}</main>
      <nav className="tabbar" aria-label="Secciones">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} className={'tab' + (tab === id ? ' on' : '')} onClick={() => { setTab(id); window.scrollTo(0, 0); }} aria-current={tab === id ? 'page' : undefined}>
            <Icon />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <UIProvider>
      {cloudEnabled ? (
        <CloudRoot>
          <Shell />
        </CloudRoot>
      ) : (
        <StoreProvider>
          <Shell />
        </StoreProvider>
      )}
    </UIProvider>
  );
}

export { Empty };
