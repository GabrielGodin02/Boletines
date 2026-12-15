import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore, activeGroup, sortStudents, listName, nkey, uid } from '../store';
import {
  allTemplates, currentTemplate, renderBulletin, composeDocument, openForPrint, TABLE_STYLES,
  PLACEHOLDERS, SAMPLE_TEMPLATE_FILE, BUILTIN_TEMPLATES,
} from '../lib/templates';
import { downloadFile, readText, safeName } from '../lib/images';
import { useCloud } from '../cloud/CloudApp';
import { Empty, Field, Sheet, IconChevronL, IconChevronR, IconPrint, IconDownload, IconUpload, IconCopy, IconEdit, IconCheck, useUI } from '../ui';

const PAGE_W = 816; // carta a 96 dpi

function Preview({ html }) {
  const wrap = useRef(null);
  const frame = useRef(null);
  const [scale, setScale] = useState(0.45);
  const [h, setH] = useState(1056);

  useEffect(() => {
    const fit = () => wrap.current && setScale(Math.min(1, wrap.current.clientWidth / PAGE_W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const measure = () => {
    try {
      const d = frame.current.contentDocument;
      setH(Math.max(1056, d.documentElement.scrollHeight));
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

function TemplateSheet({ onClose }) {
  const { state, update } = useStore();
  const cloud = useCloud();
  const canAdmin = !cloud || cloud.isAdmin;
  const { toast, confirm } = useUI();
  const list = allTemplates(state);
  const cur = currentTemplate(state);
  const [editId, setEditId] = useState(null);
  const editing = state.templates.find((t) => t.id === editId);
  const fileRef = useRef(null);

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
  const patch = (k, v) => update((s) => ({ ...s, templates: s.templates.map((t) => (t.id === editId ? { ...t, [k]: v } : t)) }));
  const remove = async () => {
    if (!(await confirm({ title: 'Eliminar plantilla', body: `¿Eliminar “${editing.name}”?`, ok: 'Eliminar', danger: true }))) return;
    update((s) => ({ ...s, templates: s.templates.filter((t) => t.id !== editId), templateId: s.templateId === editId ? 'clasico' : s.templateId }));
    setEditId(null);
  };

  if (editing) {
    const usesTable = /\{\{\s*tabla_notas\s*\}\}/.test(editing.html);
    return (
      <Sheet
        wide
        title="Editar plantilla"
        onClose={() => setEditId(null)}
        footer={<><button className="btn danger ghost" onClick={remove}>Eliminar</button><button className="btn primary" onClick={() => setEditId(null)}>Listo</button></>}
      >
        <Field label="Nombre de la plantilla"><input value={editing.name} onChange={(e) => patch('name', e.target.value)} /></Field>
        <Field label="Estilo de la tabla de notas" hint="Se aplica donde pongas {{tabla_notas}}.">
          <select value={editing.tableStyle} onChange={(e) => patch('tableStyle', e.target.value)}>
            {Object.entries(TABLE_STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        <Field label="Diseño (HTML y CSS)" hint="Cambia textos, colores y orden. Los marcadores {{así}} se reemplazan con los datos de cada estudiante.">
          <textarea className="code" rows={14} spellCheck={false} value={editing.html} onChange={(e) => patch('html', e.target.value)} />
        </Field>
        {!usesTable && <p className="warn">Esta plantilla no incluye {'{{tabla_notas}}'}, así que no mostrará las notas.</p>}
        <details className="card inner">
          <summary><b>Marcadores disponibles</b></summary>
          <ul className="ph-list">
            {PLACEHOLDERS.map(([k, d]) => <li key={k}><code>{`{{${k}}}`}</code> <span className="muted">{d}</span></li>)}
          </ul>
        </details>
      </Sheet>
    );
  }

  return (
    <Sheet title="Plantillas de boletín" onClose={onClose} wide>
      <ul className="tpl-list">
        {list.map((t) => (
          <li key={t.id} className={'tpl' + (t.id === cur.id ? ' on' : '')}>
            <button className="tpl-main" onClick={() => choose(t.id)} aria-pressed={t.id === cur.id}>
              <span className="tick">{t.id === cur.id && <IconCheck size={18} />}</span>
              <span className="grow">
                <b>{t.name}</b>
                <span className="muted block">{t.desc || 'Plantilla propia'}</span>
              </span>
            </button>
            <div className="tpl-actions">
              {canAdmin && (t.builtin ? (
                <button className="btn small" onClick={() => duplicate(t)}><IconCopy size={16} /> Personalizar</button>
              ) : (
                <button className="btn small" onClick={() => setEditId(t.id)}><IconEdit size={16} /> Editar</button>
              ))}
            </div>
          </li>
        ))}
      </ul>

      {canAdmin ? (
      <div className="card inner">
        <b>Usar mi propia plantilla</b>
        <p className="muted">Sube un archivo .html con el diseño de tu colegio. Donde quieras los datos escribe marcadores como {'{{estudiante}}'} o {'{{tabla_notas}}'}. Descarga el ejemplo para ver todos.</p>
        <div className="toolbar wrap">
          <button className="btn" onClick={() => fileRef.current.click()}><IconUpload size={18} /> Subir plantilla</button>
          <button className="btn" onClick={() => downloadFile('plantilla-ejemplo.html', SAMPLE_TEMPLATE_FILE())}><IconDownload size={18} /> Descargar ejemplo</button>
          <input ref={fileRef} type="file" accept=".html,.htm,text/html" hidden onChange={upload} />
        </div>
      </div>
      ) : <p className="hint">Solo los administradores del colegio pueden crear o editar plantillas. Tu elección aquí es solo para imprimir en este momento.</p>}
    </Sheet>
  );
}

export default function Bulletins() {
  const { state, update } = useStore();
  const { toast } = useUI();
  const g = activeGroup(state);
  const p = state.ui.period;
  const studs = useMemo(() => sortStudents(state.students.filter((x) => x.groupId === g?.id)), [state.students, g]);
  const [sid, setSid] = useState(null);
  const [tplSheet, setTplSheet] = useState(false);
  const student = studs.find((x) => x.id === sid) || studs[0];
  const tpl = currentTemplate(state);

  const html = useMemo(
    () => (student ? composeDocument([renderBulletin(state, student, p, tpl)], { preview: true }) : ''),
    [state, student, p, tpl]
  );

  if (!g) return <Empty title="Primero crea un grupo">Ve a Estudiantes para empezar.</Empty>;
  if (!studs.length) return <Empty title="Este grupo no tiene estudiantes">Agrega estudiantes y notas para generar boletines.</Empty>;

  const idx = studs.indexOf(student);
  const go = (d) => setSid(studs[(idx + d + studs.length) % studs.length].id);
  const note = state.notes[nkey(student.id, p)] || {};
  const setNote = (k, v) => update((s) => ({ ...s, notes: { ...s.notes, [nkey(student.id, p)]: { ...(s.notes[nkey(student.id, p)] || {}), [k]: v } } }));

  const docFor = (list, opts) => composeDocument(list.map((x) => renderBulletin(state, x, p, tpl)), opts);
  const printOne = () => openForPrint(docFor([student], { toolbar: true }));
  const printAll = () => { openForPrint(docFor(studs, { toolbar: true })); toast(`Preparando ${studs.length} boletines`); };
  const download = () => downloadFile(`Boletin_${safeName(student.last + ' ' + student.first)}_${safeName(state.periods[p])}.html`, docFor([student], {}));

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
        <button className="btn small" onClick={() => setTplSheet(true)}>Cambiar / editar</button>
      </div>

      <Preview html={html} />

      <section className="card">
        <h3 className="h3">Datos de este boletín</h3>
        <div className="two">
          <Field label="Inasistencias">
            <input inputMode="numeric" value={note.fallas || ''} onChange={(e) => setNote('fallas', e.target.value.replace(/[^\d]/g, ''))} placeholder="0" />
          </Field>
        </div>
        <Field label="Observaciones" hint={`Para ${student.first} en ${state.periods[p]}. Aparece en el boletín.`}>
          <textarea rows={4} value={note.obs || ''} onChange={(e) => setNote('obs', e.target.value)} placeholder="Escribe aquí la observación del docente…" />
        </Field>
      </section>

      <div className="actions">
        <button className="btn primary" onClick={printOne}><IconPrint size={18} /> Imprimir / PDF</button>
        <button className="btn" onClick={download}><IconDownload size={18} /> Descargar</button>
        <button className="btn" onClick={printAll}>Todo el grupo ({studs.length})</button>
      </div>
      <p className="hint center">Para guardar en PDF desde el celular: toca “Imprimir / PDF” y en el diálogo elige “Guardar como PDF”.</p>

      {tplSheet && <TemplateSheet onClose={() => setTplSheet(false)} />}
    </>
  );
}

export { BUILTIN_TEMPLATES };
