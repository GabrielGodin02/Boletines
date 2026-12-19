import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore, activeGroup, sortStudents, listName, nkey, uid } from '../store';
import {
  allTemplates, currentTemplate, renderBulletin, composeDocument, openForPrint, TABLE_STYLES,
  PLACEHOLDERS, SAMPLE_TEMPLATE_FILE, BUILTIN_TEMPLATES, designFor,
} from '../lib/templates';
import { downloadFile, readText, safeName } from '../lib/images';
import { FONTS, PAGES, getDesign } from '../lib/design';
import { buildPdf, savePdf } from '../lib/pdf';
import { isDocx, readModel, parseDocx, modelToHtmlField, usesNotes } from '../lib/docx';
import { LOGO_POS, TEXT_ALIGN, TITLE_MODE, MIO_FIELDS, TABLES, HEADS, getMio } from '../lib/mio';
import { FIELDS, MAX_ROWS, MAX_DIV, DEFAULT_ROWS, getLayout } from '../lib/layout';
import { useCloud } from '../cloud/CloudApp';
import { Empty, Field, Sheet, IconChevronL, IconChevronR, IconPrint, IconDownload, IconUpload, IconCopy, IconEdit, IconCheck, useUI } from '../ui';

function Preview({ html, pageW, pageH }) {
  const PAGE_W = pageW;
  const wrap = useRef(null);
  const frame = useRef(null);
  const [scale, setScale] = useState(0.45);
  const [h, setH] = useState(pageH);

  useEffect(() => {
    const fit = () => wrap.current && setScale(Math.min(1, wrap.current.clientWidth / PAGE_W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap.current);
    return () => ro.disconnect();
    // eslint-disable-next-line
  }, [PAGE_W]);

  const measure = () => {
    try {
      const d = frame.current.contentDocument;
      setH(Math.max(pageH, d.documentElement.scrollHeight));
    } catch (e) { /* nada */ }
  };

  return (
    <div className="preview" ref={wrap} style={{ height: h * scale }}>
      <iframe
        ref={frame}
        title="Vista previa del boletín"
        sandbox="allow-same-origin"
        srcDoc={html}
        onLoad={measure}
        style={{ width: PAGE_W, height: h, transform: `scale(${scale})` }}
      />
    </div>
  );
}

function CopyMarker({ k, d }) {
  const { toast } = useUI();
  const text = `{{${k}}}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast(`Copiado ${text}. Pégalo en tu Word.`); } catch (e) { toast(`Escribe ${text} en tu Word`); }
  };
  return (
    <li>
      <button className="marker" onClick={copy} title="Copiar"><code>{text}</code><IconCopy size={14} /></button>
      <span className="muted">{d}</span>
    </li>
  );
}

function TemplateSheet({ onClose, onMio }) {
  const { state, update } = useStore();
  const cloud = useCloud();
  const canAdmin = !cloud || cloud.isAdmin;
  const { toast, confirm } = useUI();
  const list = allTemplates(state);
  const cur = currentTemplate(state);
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copyFrom, setCopyFrom] = useState('clasico');
  const editing = state.templates.find((t) => t.id === editId);
  const fileRef = useRef(null);
  const wordRef = useRef(null);
  const replaceRef = useRef(null);

  const choose = (id) => update((s) => ({ ...s, templateId: id }));
  const duplicate = (t) => {
    const id = uid();
    update((s) => ({ ...s, templates: [...s.templates, { id, name: `${t.name} (copia)`, tableStyle: t.tableStyle, html: t.html }], templateId: id }));
    setEditId(id);
  };
  const upload = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const html = await readText(file);
      if (!/<\w+/.test(html)) return toast('El archivo no parece una plantilla HTML');
      const id = uid();
      update((s) => ({ ...s, templates: [...s.templates, { id, name: file.name.replace(/\.[^.]+$/, ''), tableStyle: 'clasico', html }], templateId: id }));
      setEditId(id);
      toast('Plantilla cargada');
    } catch (err) { toast(err.message); }
  };
  const uploadWord = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.docx$/i.test(file.name)) return toast('Sube un archivo de Word guardado como .docx. Si es .doc, ábrelo en Word y guárdalo como .docx.');
    setBusy(true);
    try {
      const model = await parseDocx(file);
      const id = uid();
      update((s) => ({ ...s, templates: [...s.templates, { id, name: file.name.replace(/\.docx$/i, ''), tableStyle: 'colombia', html: modelToHtmlField(model) }], templateId: id }));
      setEditId(id);
      toast(usesNotes(model) ? 'Plantilla de Word cargada' : 'Cargada, pero falta el marcador {{tabla_notas}}');
    } catch (err) { toast(err.message || 'No se pudo leer el Word'); }
    setBusy(false);
  };
  const replaceWord = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const model = await parseDocx(file);
      update((s) => ({ ...s, templates: s.templates.map((t) => (t.id === editId ? { ...t, html: modelToHtmlField(model) } : t)) }));
      toast('Archivo actualizado');
    } catch (err) { toast(err.message || 'No se pudo leer el Word'); }
    setBusy(false);
  };
  const patch = (k, v) => update((s) => ({ ...s, templates: s.templates.map((t) => (t.id === editId ? { ...t, [k]: v } : t)) }));
  const remove = async () => {
    if (!(await confirm({ title: 'Eliminar plantilla', body: `¿Eliminar “${editing.name}”?`, ok: 'Eliminar', danger: true }))) return;
    update((s) => ({ ...s, templates: s.templates.filter((t) => t.id !== editId), templateId: s.templateId === editId ? 'clasico' : s.templateId }));
    setEditId(null);
  };

  if (editing) {
    const word = isDocx(editing);
    const usesTable = word ? usesNotes(readModel(editing)) : /\{\{\s*tabla_notas\s*\}\}/.test(editing.html);
    return (
      <Sheet
        wide
        title={word ? 'Plantilla de Word' : 'Editar plantilla'}
        onClose={() => setEditId(null)}
        footer={<><button className="btn danger ghost" onClick={remove}>Eliminar</button><button className="btn primary" onClick={() => setEditId(null)}>Listo</button></>}
      >
        <Field label="Nombre de la plantilla"><input value={editing.name} onChange={(e) => patch('name', e.target.value)} /></Field>
        <Field label="Estilo de la tabla de notas" hint="Se aplica donde pongas {{tabla_notas}}.">
          <select value={editing.tableStyle} onChange={(e) => patch('tableStyle', e.target.value)}>
            {Object.entries(TABLE_STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        {word ? (
          <div className="card inner">
            <b>¿Quieres cambiar el diseño?</b>
            <p className="muted">Edita tu Word en el computador o el celular y vuelve a subirlo aquí. Se reemplaza el diseño y se conservan los demás datos.</p>
            <button className="btn" disabled={busy} onClick={() => replaceRef.current.click()}><IconUpload size={18} /> {busy ? 'Leyendo…' : 'Subir el Word corregido'}</button>
            <input ref={replaceRef} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={replaceWord} />
          </div>
        ) : (
          <Field label="Diseño (HTML y CSS)" hint="Cambia textos, colores y orden. Los marcadores {{así}} se reemplazan con los datos de cada estudiante.">
            <textarea className="code" rows={14} spellCheck={false} value={editing.html} onChange={(e) => patch('html', e.target.value)} />
          </Field>
        )}
        {!usesTable && <p className="warn">Esta plantilla no incluye {'{{tabla_notas}}'}, así que no mostrará las notas.</p>}
        <Markers />
      </Sheet>
    );
  }

  const design = getDesign(state);
  const setDesign = (k, v) => update((s) => ({ ...s, design: { ...(s.design || {}), v: 2, [k]: v } }));

  return (
    <Sheet title="Plantilla y diseño" onClose={onClose} wide>
      <ul className="tpl-list">
        {list.map((t) => (
          <li key={t.id} className={'tpl' + (t.id === cur.id ? ' on' : '')}>
            <button className="tpl-main" onClick={() => choose(t.id)} aria-pressed={t.id === cur.id}>
              <span className="tick">{t.id === cur.id && <IconCheck size={18} />}</span>
              <span className="grow">
                <b>{t.name}</b>
                <span className="muted block">{t.desc || (isDocx(t) ? 'Tu plantilla de Word' : 'Plantilla propia (HTML)')}</span>
              </span>
            </button>
            <div className="tpl-actions">
              {canAdmin && !t.builtin && <button className="btn small" onClick={() => setEditId(t.id)}><IconEdit size={16} /> Editar</button>}
              {canAdmin && t.id === 'mio' && <button className="btn small" onClick={() => { choose('mio'); onMio(); }}><IconEdit size={16} /> Personalizar</button>}
            </div>
          </li>
        ))}
      </ul>

      <div className="card inner">
        <b>Diseño de los boletines</b>
        <p className="muted">Se aplica a la vista previa y al PDF, también en tus plantillas de Word y HTML. En “Automático” se respeta la letra y la hoja de tu plantilla.</p>
        <fieldset className="plain" disabled={!canAdmin}>
          <div className="two">
            <Field label="Tipo de letra">
              <select value={design.fontSet} onChange={(e) => setDesign('font', e.target.value)}>
                <option value="">Automático (el de la plantilla)</option>
                {Object.entries(FONTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
            <Field label="Tamaño de hoja">
              <select value={design.pageSet} onChange={(e) => setDesign('page', e.target.value)}>
                <option value="">Automático (el de la plantilla)</option>
                {Object.entries(PAGES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Color del boletín" hint="Franjas y encabezados de la tabla. No cambia el color de la app.">
            <div className="color-row">
              <input type="color" className="color" value={design.color} onChange={(e) => setDesign('color', e.target.value)} />
              <button className="btn small ghost" onClick={() => setDesign('color', '')} disabled={!(state.design && state.design.color)}>Usar el color del colegio</button>
            </div>
          </Field>
        </fieldset>
        {!canAdmin && <p className="hint">Solo los administradores pueden cambiar el diseño.</p>}
      </div>

      {canAdmin ? (
        <div className="card inner">
          <b>Usar el formato que ya tengo en Word</b>
          <ol className="how">
            <li>Descarga el Word de ejemplo (o abre el tuyo).</li>
            <li>Donde quieras un dato, escribe su marcador, por ejemplo <code>{'{{estudiante}}'}</code>. Toca la lista de marcadores para copiarlos.</li>
            <li>Escribe <code>{'{{tabla_notas}}'}</code> donde quieras la tabla de materias, competencias y notas.</li>
            <li>Sube el archivo aquí. Listo: cada boletín sale con tu diseño y en PDF.</li>
          </ol>
          <div className="toolbar wrap">
            <button className="btn primary" disabled={busy} onClick={() => wordRef.current.click()}><IconUpload size={18} /> {busy ? 'Leyendo…' : 'Subir mi Word (.docx)'}</button>
            <a className="btn" href={`${process.env.PUBLIC_URL || '.'}/plantilla-boletin.docx`} download="plantilla-boletin.docx"><IconDownload size={18} /> Word de ejemplo</a>
            <input ref={wordRef} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={uploadWord} />
          </div>
          <p className="hint">¿Tu formato está en PDF? Ábrelo con Word (Archivo → Abrir convierte el PDF a Word), guárdalo como .docx y agrégale los marcadores.</p>
          <Markers />
          <details className="adv">
            <summary>Opciones avanzadas (HTML)</summary>
            <p className="muted">Solo si sabes HTML y CSS. Sube un .html o crea una copia editable de una plantilla incluida.</p>
            <div className="toolbar wrap">
              <button className="btn small" onClick={() => fileRef.current.click()}><IconUpload size={16} /> Subir HTML</button>
              <button className="btn small" onClick={() => downloadFile('plantilla-ejemplo.html', SAMPLE_TEMPLATE_FILE())}><IconDownload size={16} /> HTML de ejemplo</button>
              <input ref={fileRef} type="file" accept=".html,.htm,text/html" hidden onChange={upload} />
            </div>
            <div className="toolbar wrap">
              <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} aria-label="Plantilla a copiar">
                {BUILTIN_TEMPLATES.filter((t) => t.id !== 'mio').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <button className="btn small" onClick={() => duplicate(BUILTIN_TEMPLATES.find((t) => t.id === copyFrom))}><IconCopy size={16} /> Crear copia editable</button>
            </div>
          </details>
        </div>
      ) : <p className="hint">Solo los administradores del colegio pueden crear o editar plantillas. Tu elección aquí es solo para imprimir en este momento.</p>}
    </Sheet>
  );
}

function Chips({ label, value, options, onPick }) {
  return (
    <div className="field">
      <span className="lbl">{label}</span>
      <div className="chips">
        {options.map(([k, t]) => (
          <button key={String(k)} type="button" className={'chip' + (value === k ? ' on' : '')} aria-pressed={value === k} onClick={() => onPick(k)}>{t}</button>
        ))}
      </div>
    </div>
  );
}

function MioSheet({ onClose, student, p }) {
  const { state, update } = useStore();
  const cfg = getMio(state);
  const tpl = currentTemplate(state);
  const design = designFor(state, tpl);
  const set = (patch) => update((s) => ({ ...s, templateId: 'mio', design: { ...(s.design || {}), v: 2, m: { ...((s.design && s.design.m) || {}), ...patch } } }));
  const flag = (k, label) => (
    <button type="button" className={'chip' + (cfg[k] ? ' on' : '')} aria-pressed={!!cfg[k]} onClick={() => set({ [k]: cfg[k] ? 0 : 1 })}>{label}</button>
  );
  const html = useMemo(
    () => composeDocument([renderBulletin(state, student, p, tpl)], { preview: true, design }),
    // eslint-disable-next-line
    [state, student, p, tpl, design.page]
  );
  const toggleField = (k) => set({ f: cfg.f.includes(k) ? cfg.f.filter((x) => x !== k) : [...cfg.f, k] });
  return (
    <Sheet title="Mi boletín" onClose={onClose} wide>
      <p className="muted">Toca las opciones y mira cómo queda. No necesitas saber nada de diseño.</p>
      <Preview key={design.page + 'mio'} html={html} pageW={design.pageDef.w} pageH={design.pageDef.h} />
      <div className="card inner">
        <b>Encabezado</b>
        <Chips label="Logo" value={cfg.logo} options={LOGO_POS} onPick={(v) => set({ logo: v })} />
        <Chips label="Texto del colegio" value={cfg.text} options={TEXT_ALIGN} onPick={(v) => set({ text: v })} />
        <div className="field"><span className="lbl">Fondo del encabezado</span><div className="chips">{flag('band', 'Sobre franja de color')}</div></div>
        <Chips label="Título del boletín" value={cfg.title} options={TITLE_MODE} onPick={(v) => set({ title: v })} />
      </div>
      <div className="card inner">
        <b>Datos del estudiante</b>
        <div className="field">
          <span className="lbl">¿Qué datos quieres mostrar?</span>
          <div className="chips">
            {MIO_FIELDS.map(([k, t]) => (
              <button key={k} type="button" className={'chip' + (cfg.f.includes(k) ? ' on' : '')} aria-pressed={cfg.f.includes(k)} onClick={() => toggleField(k)}>{t}</button>
            ))}
          </div>
          <span className="hint">El nombre siempre aparece.</span>
        </div>
        <div className="field"><span className="lbl">Otras opciones</span><div className="chips">{flag('photo', 'Foto del estudiante')}{flag('grid', 'Con cuadrícula')}</div></div>
      </div>
      <div className="card inner">
        <b>Notas</b>
        <Chips label="Tabla" value={cfg.table} options={TABLES} onPick={(v) => set({ table: v })} />
        <Chips label="Encabezado de la tabla" value={cfg.head} options={HEADS} onPick={(v) => set({ head: v })} />
      </div>
      <div className="card inner">
        <b>Al final del boletín</b>
        <div className="chips">{flag('sum', 'Promedio y puesto')}</div>
        <p className="muted">Las observaciones, la escala y las firmas se quitan o se ponen en "Datos del estudiante".</p>
      </div>
      <button className="btn primary" onClick={onClose}><IconCheck size={18} /> Listo, usar este diseño</button>
    </Sheet>
  );
}

function LayoutSheet({ onClose, student, p }) {
  const { state, update } = useStore();
  const cfg = getLayout(state);
  const tpl = currentTemplate(state);
  const design = designFor(state, tpl);
  const setB = (patch) => update((s) => ({ ...s, design: { ...(s.design || {}), v: 2, b: { ...((s.design && s.design.b) || {}), ...patch } } }));
  const rows = cfg.rows;
  const setRows = (r) => setB({ rows: r });
  const html = useMemo(
    () => composeDocument([renderBulletin(state, student, p, tpl)], { preview: true, design }),
    // eslint-disable-next-line
    [state, student, p, tpl, design.page]
  );
  const setCount = (i, n) => {
    const cur = rows[i];
    const next = cur.slice(0, n);
    FIELDS.forEach(([k]) => { if (next.length < n && !next.includes(k) && !rows.some((r) => r.includes(k))) next.push(k); });
    FIELDS.forEach(([k]) => { if (next.length < n && !next.includes(k)) next.push(k); });
    setRows(rows.map((r, j) => (j === i ? next : r)));
  };
  const setField = (i, d, k) => setRows(rows.map((r, j) => (j === i ? r.map((x, e) => (e === d ? k : x)) : r)));
  const addRow = () => {
    const free = FIELDS.find(([k]) => !rows.some((r) => r.includes(k)));
    setRows([...rows, [(free || FIELDS[1])[0]]]);
  };
  const flag = (k, label) => (
    <button type="button" className={'chip' + (cfg[k] ? ' on' : '')} aria-pressed={!!cfg[k]} onClick={() => setB({ [k]: cfg[k] ? 0 : 1 })}>{label}</button>
  );
  return (
    <Sheet title="Datos del estudiante" onClose={onClose} wide>
      <p className="muted">El nombre y el logo del colegio siempre aparecen arriba. Aquí armas el cuadro con los datos del estudiante. Funciona con la plantilla que tengas elegida ({tpl.name}). En una plantilla de Word o HTML tuya, si no tiene el marcador {'{{datos_estudiante}}'}, el cuadro se pone justo encima de la tabla de notas.</p>
      <Preview key={design.page + tpl.id} html={html} pageW={design.pageDef.w} pageH={design.pageDef.h} />

      {!rows ? (
        <div className="card inner">
          <b>Ahora usas los datos de la plantilla</b>
          <p className="muted">Si quieres elegir tú qué datos van y cómo se dividen, arma tu propio cuadro.</p>
          <button className="btn primary" onClick={() => setRows(DEFAULT_ROWS)}>Armar mi cuadro de datos</button>
        </div>
      ) : (
        <>
          {rows.map((r, i) => (
            <div className="card inner" key={i}>
              <div className="toolbar">
                <b className="grow">Fila {i + 1}</b>
                <button className="btn small ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))} disabled={rows.length === 1} aria-label={`Quitar la fila ${i + 1}`}>Quitar fila</button>
              </div>
              <div className="field">
                <span className="lbl">¿En cuántas divisiones?</span>
                <div className="chips">
                  {Array.from({ length: MAX_DIV }, (_, n) => n + 1).map((n) => (
                    <button key={n} type="button" className={'chip' + (r.length === n ? ' on' : '')} aria-pressed={r.length === n} onClick={() => setCount(i, n)}>{n}</button>
                  ))}
                </div>
              </div>
              {r.map((k, d) => (
                <Field key={d} label={`División ${d + 1}`}>
                  <select value={k} onChange={(e) => setField(i, d, e.target.value)}>
                    {FIELDS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </Field>
              ))}
            </div>
          ))}
          <div className="toolbar wrap">
            {rows.length < MAX_ROWS && <button className="btn" onClick={addRow}>+ Agregar fila</button>}
            <button className="btn ghost" onClick={() => setRows(null)}>Volver al diseño de la plantilla</button>
          </div>
          <div className="card inner">
            <b>Foto</b>
            <div className="chips">{flag('photo', 'Mostrar la foto del estudiante')}</div>
          </div>
        </>
      )}

      <div className="card inner">
        <b>Al final del boletín</b>
        <p className="muted">Quita lo que no necesites.</p>
        <div className="chips">{flag('obs', 'Observaciones')}{flag('esc', 'Escala de valoración')}{flag('sig', 'Firmas')}</div>
      </div>
      <button className="btn primary" onClick={onClose}><IconCheck size={18} /> Listo</button>
    </Sheet>
  );
}

function Markers() {
  return (
    <details className="card inner">
      <summary><b>Lista de marcadores</b> <span className="muted">(toca uno para copiarlo)</span></summary>
      <ul className="ph-list">
        {PLACEHOLDERS.map(([k, d]) => <CopyMarker key={k} k={k} d={d} />)}
      </ul>
    </details>
  );
}

export default function Bulletins() {
  const { state, update } = useStore();
  const { toast } = useUI();
  const cloud = useCloud();
  const g = activeGroup(state);
  const p = state.ui.period;
  const studs = useMemo(() => sortStudents(state.students.filter((x) => x.groupId === g?.id)), [state.students, g]);
  const [sid, setSid] = useState(null);
  const [tplSheet, setTplSheet] = useState(false);
  const [layoutSheet, setLayoutSheet] = useState(false);
  const [mioSheet, setMioSheet] = useState(false);
  const student = studs.find((x) => x.id === sid) || studs[0];
  const tpl = currentTemplate(state);

  const design = designFor(state, tpl);
  const html = useMemo(
    () => (student ? composeDocument([renderBulletin(state, student, p, tpl)], { preview: true, design }) : ''),
    // eslint-disable-next-line
    [state, student, p, tpl, design.page]
  );
  const [busy, setBusy] = useState(false);

  if (!g) return <Empty title="Primero crea un grupo">Ve a Estudiantes para empezar.</Empty>;
  if (!studs.length) return <Empty title="Este grupo no tiene estudiantes">Agrega estudiantes y notas para generar boletines.</Empty>;

  const idx = studs.indexOf(student);
  const go = (d) => setSid(studs[(idx + d + studs.length) % studs.length].id);
  const noteLocked = !!(state.groups.find((x) => x.id === student.groupId) || {}).limited;
  const note = state.notes[nkey(student.id, p)] || {};
  const setNote = (k, v) => update((s) => ({ ...s, notes: { ...s.notes, [nkey(student.id, p)]: { ...(s.notes[nkey(student.id, p)] || {}), [k]: v } } }));

  const docFor = (list, opts) => composeDocument(list.map((x) => renderBulletin(state, x, p, tpl)), { ...opts, design });
  const printOne = () => { openForPrint(docFor([student], { toolbar: true })); window.dispatchEvent(new Event('guide-bulletin')); };
  const makePdf = async (list, name) => {
    setBusy(true);
    try {
      savePdf(await buildPdf(state, list, p, tpl), name);
      window.dispatchEvent(new Event('guide-bulletin'));
      toast('PDF descargado');
    } catch (err) {
      toast('No se pudo crear el PDF. Intenta de nuevo.');
    }
    setBusy(false);
  };
  const pdfOne = () => makePdf([student], `Boletin_${safeName(student.last + ' ' + student.first)}_${safeName(state.periods[p])}.pdf`);
  const pdfAll = () => makePdf(studs, `Boletines_${safeName(g.name)}_${safeName(state.periods[p])}.pdf`);

  return (
    <>
      <div className="stu-nav">
        <button className="icon-btn" onClick={() => go(-1)} aria-label="Estudiante anterior"><IconChevronL /></button>
        <select value={student.id} onChange={(e) => setSid(e.target.value)} aria-label="Estudiante">
          {studs.map((s) => <option key={s.id} value={s.id}>{listName(s)}</option>)}
        </select>
        <button className="icon-btn" onClick={() => go(1)} aria-label="Estudiante siguiente"><IconChevronR /></button>
      </div>

      <div className="tpl-bar">
        <div className="grow"><span className="eyebrow">Plantilla</span><div className="name">{tpl.name}</div></div>
        <div className="tpl-btns">
          {(!cloud || cloud.isAdmin) && <button className="btn small" onClick={() => setLayoutSheet(true)}>Datos del estudiante</button>}
          <button className="btn small" onClick={() => setTplSheet(true)}>Plantilla y diseño</button>
        </div>
      </div>

      <Preview key={design.page + tpl.id} html={html} pageW={design.pageDef.w} pageH={design.pageDef.h} />

      <section className="card">
        <h3 className="h3">Datos de este boletín</h3>
        {noteLocked && <p className="hint">Las inasistencias y observaciones las llena el director de grupo.</p>}
        <div className="two">
          <Field label="Inasistencias">
            <input inputMode="numeric" disabled={noteLocked} value={note.fallas || ''} onChange={(e) => setNote('fallas', e.target.value.replace(/[^\d]/g, ''))} placeholder="0" />
          </Field>
        </div>
        <Field label="Observaciones" hint={`Para ${student.first} en ${state.periods[p]}. Aparece en el boletín.`}>
          <textarea rows={4} disabled={noteLocked} value={note.obs || ''} onChange={(e) => setNote('obs', e.target.value)} placeholder="Escribe aquí la observación del docente…" />
        </Field>
      </section>

      <div className="actions">
        <button className="btn primary" onClick={pdfOne} disabled={busy}><IconDownload size={18} /> {busy ? 'Creando PDF…' : 'Descargar PDF'}</button>
        <button className="btn" onClick={pdfAll} disabled={busy}>PDF de todo el grupo ({studs.length})</button>
        <button className="btn" onClick={printOne}><IconPrint size={18} /> Imprimir</button>
      </div>

      {tplSheet && <TemplateSheet onClose={() => setTplSheet(false)} onMio={() => { setTplSheet(false); setMioSheet(true); }} />}
      {mioSheet && <MioSheet student={student} p={p} onClose={() => setMioSheet(false)} />}
      {layoutSheet && <LayoutSheet student={student} p={p} onClose={() => setLayoutSheet(false)} />}
    </>
  );
}

export { BUILTIN_TEMPLATES };
