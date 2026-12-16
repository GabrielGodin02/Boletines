import React, { useRef, useState } from 'react';
import { useStore, defaultState, demoState, mergeState } from '../store';
import { SCALE_PRESETS, makeScale, ranges } from '../lib/scale';
import { resizeImage, readText, downloadFile } from '../lib/images';
import { Field, IconUpload, IconDownload, IconPlus, useUI } from '../ui';
import { useCloud } from '../cloud/CloudApp';
import Team from '../cloud/Team';

export default function Settings() {
  const { state, update, replace, saveError } = useStore();
  const { confirm, toast } = useUI();
  const cloud = useCloud();
  const canAdmin = !cloud || cloud.isAdmin;
  const sch = state.school;
  const sc = state.scale;
  const fileBackup = useRef(null);

  const setSchool = (k) => (e) => update((s) => ({ ...s, school: { ...s.school, [k]: e.target.value } }));

  const pickLogo = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const logo = await resizeImage(f, { max: 700, type: 'image/webp', quality: 0.92, trim: true });
      update((s) => ({ ...s, school: { ...s.school, logo } }));
    } catch (err) { toast(err.message); }
  };

  const setPeriodName = (i) => (e) => update((s) => ({ ...s, periods: s.periods.map((n, j) => (j === i ? e.target.value : n)) }));
  const addPeriod = () => update((s) => (s.periods.length >= 8 ? s : { ...s, periods: [...s.periods, `Periodo ${s.periods.length + 1}`] }));
  const removePeriod = async () => {
    if (state.periods.length <= 1) return;
    const last = state.periods.length - 1;
    const has = Object.keys(state.grades).some((k) => k.endsWith('|' + last));
    if (has && !(await confirm({ title: 'Quitar último periodo', body: `“${state.periods[last]}” tiene notas guardadas. Si lo quitas quedarán ocultas.`, ok: 'Quitar', danger: true }))) return;
    update((s) => ({ ...s, periods: s.periods.slice(0, -1), ui: { ...s.ui, period: Math.min(s.ui.period, last - 1) } }));
  };

  const setScalePreset = (e) => update((s) => ({ ...s, scale: makeScale(e.target.value) }));
  const setThr = (k) => (e) => update((s) => ({ ...s, scale: { ...s.scale, [k]: Number(e.target.value) } }));

  const exportBackup = () => {
    const d = new Date().toISOString().slice(0, 10);
    downloadFile(`copia-boletines-${d}.json`, JSON.stringify(state), 'application/json');
  };
  const importBackup = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await readText(f));
      if (!data || !Array.isArray(data.groups) || !Array.isArray(data.students)) throw new Error();
      if (!(await confirm({ title: 'Restaurar copia', body: 'Esto reemplaza todos los datos actuales de la app por los de la copia.', ok: 'Restaurar', danger: true }))) return;
      replace(mergeState(defaultState(), data));
      toast('Copia restaurada');
    } catch (err) { toast('El archivo no es una copia válida'); }
  };
  const loadDemo = async () => {
    if (!(await confirm({ title: 'Cargar datos de ejemplo', body: 'Se agregará un grupo de ejemplo con estudiantes, materias y notas. Tus datos actuales se conservan.', ok: 'Cargar' }))) return;
    update((s) => demoState(s));
    toast('Datos de ejemplo cargados');
  };
  const [delText, setDelText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const isOwner = !!cloud && cloud.role === 'owner';
  const deleteSchool = async () => {
    if (!cloud || deleting) return;
    if (delText.trim() !== cloud.schoolName.trim()) { toast('Escribe el nombre exacto del colegio'); return; }
    if (!(await confirm({ title: 'Eliminar colegio', body: 'Se borrarán para siempre el colegio, grupos, estudiantes, notas, plantillas, logo y fotos, y todos los docentes perderán el acceso. No se puede deshacer.', ok: 'Eliminar definitivamente', danger: true }))) return;
    setDeleting(true);
    try {
      const bucket = cloud.sb.storage.from('school-assets');
      const walk = async (prefix) => {
        const { data } = await bucket.list(prefix, { limit: 1000 });
        const files = [];
        for (const it of data || []) {
          if (it.id) files.push(prefix + '/' + it.name);
          else files.push(...(await walk(prefix + '/' + it.name)));
        }
        return files;
      };
      const files = await walk(cloud.schoolId);
      for (let i = 0; i < files.length; i += 100) await bucket.remove(files.slice(i, i + 100));
      const { error } = await cloud.sb.rpc('delete_school', { p_school: cloud.schoolId });
      if (error) throw error;
      toast('Colegio eliminado');
      cloud.onSwitch();
    } catch (err) {
      setDeleting(false);
      toast('No se pudo eliminar: ' + (err.message || 'error'));
    }
  };
  const wipe = async () => {
    if (!(await confirm({ title: 'Borrar todo', body: 'Se eliminarán colegio, grupos, estudiantes, notas y plantillas propias de este dispositivo. Descarga una copia antes si la necesitas.', ok: 'Borrar todo', danger: true }))) return;
    replace(defaultState());
  };

  return (
    <>
      {cloud && (
        <section className="card">
          <h2 className="h2">Mi cuenta</h2>
          <p><b>{cloud.schoolName}</b></p>
          <p className="muted">{cloud.email} · {cloud.role === 'teacher' ? 'Docente' : cloud.role === 'owner' ? 'Propietario' : 'Administrador'}</p>
          <div className="toolbar wrap" style={{ marginTop: 12 }}>
            <button className="btn small" onClick={() => cloud.pull().then(() => toast('Datos actualizados')).catch(() => toast('No se pudo actualizar'))}>Actualizar datos</button>
            <button className="btn small" onClick={cloud.onSwitch}>Cambiar de colegio</button>
            <button className="btn small danger ghost" onClick={cloud.signOut}>Cerrar sesión</button>
          </div>
        </section>
      )}
      {isOwner && (
        <section className="card">
          <h2 className="h2" style={{ color: 'var(--danger, #b3261e)' }}>Zona de peligro</h2>
          <p className="muted">Eliminar el colegio borra todo: grupos, estudiantes, notas, plantillas, logo y el acceso de los docentes. Solo el propietario puede hacerlo y no se puede deshacer.</p>
          <Field label={`Para confirmar escribe: ${cloud.schoolName}`}>
            <input value={delText} onChange={(e) => setDelText(e.target.value)} autoComplete="off" />
          </Field>
          <button className="btn danger" disabled={deleting || delText.trim() !== cloud.schoolName.trim()} onClick={deleteSchool}>
            {deleting ? 'Eliminando…' : 'Eliminar colegio completo'}
          </button>
        </section>
      )}
      {!canAdmin && <p className="hint" style={{ marginBottom: 12 }}>Solo los administradores pueden cambiar los datos del colegio.</p>}
      {saveError && <div className="alert">No se pudo guardar en este dispositivo (memoria llena o navegación privada). Descarga una copia de seguridad.</div>}

      <fieldset className="plain" disabled={!canAdmin}>
      <section className="card">
        <h2 className="h2">Mi institución</h2>
        <div className="logo-pick">
          <div className="logo-box">{sch.logo ? <img src={sch.logo} alt="Logo del colegio" /> : <span className="muted">Sin logo</span>}</div>
          <div className="stack">
            <label className="btn small"><IconUpload size={16} /> {sch.logo ? 'Cambiar logo' : 'Subir logo'}<input type="file" accept="image/*" hidden onChange={pickLogo} /></label>
            {sch.logo && <button className="btn small ghost" onClick={() => update((s) => ({ ...s, school: { ...s.school, logo: '' } }))}>Quitar</button>}
          </div>
        </div>
        <Field label="Nombre de la institución"><input value={sch.name} onChange={setSchool('name')} /></Field>
        <Field label="Datos bajo el nombre" hint="Una línea por dato: resolución, DANE, NIT, dirección, teléfono…">
          <textarea rows={4} value={sch.info} onChange={setSchool('info')} />
        </Field>
        <div className="two">
          <Field label="Año lectivo"><input value={sch.anio} onChange={setSchool('anio')} inputMode="numeric" /></Field>
          <Field label="Color de los boletines" hint="Solo cambia el color de los boletines, no el de la app."><input type="color" value={sch.color} onChange={setSchool('color')} className="color" /></Field>
        </div>
        <Field label="Título del boletín"><input value={sch.titulo} onChange={setSchool('titulo')} /></Field>
        <Field label="Nombre del rector(a)" hint="Aparece bajo la firma."><input value={sch.rector} onChange={setSchool('rector')} /></Field>
        <div className="two">
          <Field label="Firma izquierda"><input value={sch.firmaIzq} onChange={setSchool('firmaIzq')} /></Field>
          <Field label="Firma derecha"><input value={sch.firmaDer} onChange={setSchool('firmaDer')} /></Field>
        </div>
      </section>

      <section className="card">
        <h2 className="h2">Periodos</h2>
        {state.periods.map((n, i) => (
          <Field key={i} label={`Periodo ${i + 1}`}><input value={n} onChange={setPeriodName(i)} /></Field>
        ))}
        <div className="toolbar">
          <button className="btn small" onClick={addPeriod} disabled={state.periods.length >= 8}><IconPlus size={16} /> Agregar periodo</button>
          <button className="btn small ghost" onClick={removePeriod} disabled={state.periods.length <= 1}>Quitar el último</button>
        </div>
      </section>

      <section className="card">
        <h2 className="h2">Escala de valoración</h2>
        <Field label="Tipo de nota">
          <select value={sc.preset} onChange={setScalePreset}>
            {Object.entries(SCALE_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        <p className="muted">Desde qué nota empieza cada desempeño (ajústalo al SIEE de tu colegio):</p>
        <div className="three">
          <Field label="Superior desde"><input type="number" inputMode="decimal" step={sc.step} value={sc.superior} onChange={setThr('superior')} /></Field>
          <Field label="Alto desde"><input type="number" inputMode="decimal" step={sc.step} value={sc.alto} onChange={setThr('alto')} /></Field>
          <Field label="Básico desde"><input type="number" inputMode="decimal" step={sc.step} value={sc.basico} onChange={setThr('basico')} /></Field>
        </div>
        <div className="legend">
          {ranges(sc).map(([n, a, b]) => <span key={n}><b>{n}</b> {a} – {b}</span>)}
        </div>
      </section>

      </fieldset>

      {cloud && cloud.isAdmin && <Team />}

      <section className="card">
        <h2 className="h2">Datos y copia de seguridad</h2>
        <p className="muted">{cloud ? 'Puedes descargar una copia completa de lo que ves en el colegio.' : 'Todo se guarda en este dispositivo, sin internet ni cuentas. Descarga una copia de vez en cuando, o para pasar tus datos a otro celular.'}</p>
        <div className="toolbar wrap">
          <button className="btn" onClick={exportBackup}><IconDownload size={18} /> Descargar copia</button>
          {!cloud && <button className="btn" onClick={() => fileBackup.current.click()}><IconUpload size={18} /> Restaurar copia</button>}
          <input ref={fileBackup} type="file" accept=".json,application/json" hidden onChange={importBackup} />
        </div>
        {!cloud && (
          <div className="toolbar wrap">
            <button className="btn small" onClick={loadDemo}>Cargar datos de ejemplo</button>
            <button className="btn small danger ghost" onClick={wipe}>Borrar todo</button>
          </div>
        )}
        {cloud && <p className="hint">Tus datos están guardados en la nube del colegio. Esta copia es solo un respaldo en tu dispositivo.</p>}
      </section>
      <p className="hint center">Para instalarla como app: en Chrome abre el menú ⋮ → “Instalar app”; en iPhone, Compartir → “Agregar a pantalla de inicio”.</p>
    </>
  );
}
