import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useStore } from '../store';
import { Field, Sheet, useUI } from '../ui';
import { useCloud } from './CloudApp';

const ROLE = { owner: 'Propietario', admin: 'Administrador', teacher: 'Docente' };

function GroupsSheet({ member, schoolId, groups, onClose, onChange }) {
  const { toast } = useUI();
  const [ids, setIds] = useState(new Set(member.group_ids));
  const toggle = async (gid) => {
    const on = ids.has(gid);
    const q = on
      ? supabase.from('group_teachers').delete().match({ group_id: gid, user_id: member.user_id })
      : supabase.from('group_teachers').insert({ group_id: gid, school_id: schoolId, user_id: member.user_id });
    const { error } = await q;
    if (error) return toast('No se pudo cambiar la asignación');
    const n = new Set(ids);
    if (on) n.delete(gid); else n.add(gid);
    setIds(n);
    onChange();
  };
  return (
    <Sheet title={`Grupos de ${member.email}`} onClose={onClose}>
      {member.role !== 'teacher' && <p className="hint">Los administradores ven todos los grupos. Esta asignación solo importa si algún día pasan a docente.</p>}
      {groups.length === 0 && <p className="muted">Todavía no hay grupos.</p>}
      {groups.map((g) => (
        <label key={g.id} className="check"><input type="checkbox" checked={ids.has(g.id)} onChange={() => toggle(g.id)} /> {g.name}</label>
      ))}
    </Sheet>
  );
}

function SubjectsSheet({ member, schoolId, groups, subjects, onClose }) {
  const { toast } = useUI();
  const [ids, setIds] = useState(null);
  useEffect(() => {
    supabase.from('subject_teachers').select('subject_id').eq('school_id', schoolId).eq('user_id', member.user_id)
      .then(({ data, error }) => { if (error) { toast('No se pudieron cargar las materias'); setIds(new Set()); } else setIds(new Set((data || []).map((r) => r.subject_id))); });
  }, [schoolId, member.user_id, toast]);
  const toggle = async (sid) => {
    const on = ids.has(sid);
    const { error } = on
      ? await supabase.from('subject_teachers').delete().match({ subject_id: sid, user_id: member.user_id })
      : await supabase.from('subject_teachers').insert({ subject_id: sid, school_id: schoolId, user_id: member.user_id });
    if (error) return toast('No se pudo cambiar. Si la materia es nueva, espera unos segundos a que se guarde y vuelve a intentar.');
    const n = new Set(ids);
    if (on) n.delete(sid); else n.add(sid);
    setIds(n);
  };
  const withSubjects = groups.filter((g) => subjects.some((x) => x.groupId === g.id));
  return (
    <Sheet title={`Materias de ${member.email}`} onClose={onClose}>
      <p className="hint">Marca las materias que da este docente. Solo podrá ver y llenar las notas de esas materias. Una materia sin ningún docente marcado la trabaja quien tenga el grupo.</p>
      {ids === null && <p className="muted">Cargando…</p>}
      {ids !== null && withSubjects.length === 0 && <p className="muted">Todavía no hay materias creadas.</p>}
      {ids !== null && withSubjects.map((g) => (
        <div key={g.id} className="field">
          <span className="lbl">{g.name}</span>
          {subjects.filter((x) => x.groupId === g.id).map((x) => (
            <label key={x.id} className="check"><input type="checkbox" checked={ids.has(x.id)} onChange={() => toggle(x.id)} /> {x.name}</label>
          ))}
        </div>
      ))}
    </Sheet>
  );
}

const money = (n) => '$' + Number(n).toLocaleString('es-CO');
const dateFmt = (d) => new Date(d).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });

function PlansSheet({ usage, isOwner, schoolId, onClose }) {
  const { toast } = useUI();
  const [plans, setPlans] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    supabase.from('plans').select('*').order('sort').then(({ data }) => setPlans(data || []));
  }, []);
  const pay = async (id) => {
    setBusy(id);
    const { data, error } = await supabase.functions.invoke('billing-checkout', { body: { school_id: schoolId, plan: id } });
    let body = data;
    if (error && error.context && typeof error.context.json === 'function') { try { body = await error.context.json(); } catch (e) { /* nada */ } }
    setBusy('');
    if (error || !body || !body.url) return toast((body && body.error) || 'No se pudo iniciar el pago.');
    window.location.href = body.url;
  };
  return (
    <Sheet title="Planes" onClose={onClose}>
      <p className="muted">Todos los planes incluyen grupos, materias y boletines sin límite. Cambia cuántos docentes y estudiantes puede tener tu colegio. El pago es por 30 días con Wompi (tarjeta, PSE, Nequi) y se renueva cuando tú lo decidas.</p>
      {!isOwner && <p className="hint">Solo el propietario del colegio puede cambiar el plan.</p>}
      {plans === null ? <p className="muted">Cargando…</p> : (
        <ul className="list card flush">
          {plans.map((p) => {
            const cur = usage && usage.plan === p.id;
            return (
              <li key={p.id} className="row">
                <div className="grow">
                  <div className="name">{p.name}{cur ? ' · plan actual' : ''}</div>
                  <div className="sub muted">{`Hasta ${p.max_teachers} docentes`} · {`${p.max_students} estudiantes`} · {p.price_cop ? `${money(p.price_cop)} COP / mes` : 'Gratis'}</div>
                  {cur && usage.plan_until && p.price_cop > 0 && <div className="sub muted">Vigente hasta {dateFmt(usage.plan_until)}</div>}
                </div>
                {p.price_cop > 0 && isOwner && <button className="btn small primary" disabled={!!busy} onClick={() => pay(p.id)}>{busy === p.id ? '…' : cur ? 'Renovar' : 'Elegir'}</button>}
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}

function LinkSheet({ link, school, onClose }) {
  const { toast } = useUI();
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast('Enlace copiado'); } catch (e) { toast('Copia el enlace manualmente'); }
  };
  const wa = 'https://wa.me/?text=' + encodeURIComponent(`Te invito a trabajar los boletines de ${school}. Entra con este enlace y crea tu contraseña (sirve una sola vez y dura 7 días): ${link}`);
  return (
    <Sheet title="Enlace de invitación" onClose={onClose}>
      <p>Envíaselo al docente. Al abrirlo solo escribe su correo y crea una contraseña; ya no tiene que configurar el colegio.</p>
      <Field label="Enlace (se muestra solo ahora)"><input readOnly value={link} onFocus={(e) => e.target.select()} /></Field>
      <div className="toolbar wrap">
        <button className="btn primary" onClick={copy}>Copiar enlace</button>
        <a className="btn" href={wa} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
      </div>
      <p className="hint">Sirve para una sola persona y vence en 7 días. Si lo pierdes, quítalo de “Invitaciones pendientes” y crea otro.</p>
    </Sheet>
  );
}

export default function Team() {
  const cloud = useCloud();
  const { state } = useStore();
  const { confirm, toast } = useUI();
  const [members, setMembers] = useState(null);
  const [invites, setInvites] = useState([]);
  const [usage, setUsage] = useState(null);
  const [label, setLabel] = useState('');
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editingSubj, setEditingSubj] = useState(null);
  const [link, setLink] = useState('');
  const [plans, setPlans] = useState(false);
  const isOwner = cloud.role === 'owner';

  const load = useCallback(async () => {
    const [m, i, u] = await Promise.all([
      supabase.rpc('list_members', { p_school: cloud.schoolId }),
      supabase.from('invites').select('id, label, expires_at, created_at').eq('school_id', cloud.schoolId).is('used_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }),
      supabase.rpc('team_usage', { p_school: cloud.schoolId }),
    ]);
    if (m.error) return toast('No se pudo cargar el equipo');
    setMembers(m.data);
    setInvites(i.data || []);
    if (!u.error) setUsage(u.data);
  }, [cloud.schoolId, toast]);
  useEffect(() => { load(); }, [load]);

  const used = usage ? usage.teachers + usage.pending : 0;
  const full = usage ? used >= usage.max : false;

  const invite = async (e) => {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase.rpc('create_invite', { p_school: cloud.schoolId, p_group_ids: [...picked], p_label: label.trim() });
    setBusy(false);
    if (error) {
      if (/LIMITE_DOCENTES/.test(error.message)) { toast('Llegaste al límite de docentes de tu plan.'); setPlans(true); return; }
      return toast('No se pudo crear el enlace.');
    }
    setLink(`${window.location.origin}${window.location.pathname}#invitacion=${data}`);
    setLabel(''); setPicked(new Set());
    load();
  };

  const revoke = async (inv) => {
    if (!(await confirm({ title: 'Quitar invitación', body: 'El enlace dejará de funcionar.', ok: 'Quitar', danger: true }))) return;
    const { error } = await supabase.from('invites').delete().eq('id', inv.id);
    if (error) return toast('No se pudo quitar');
    load();
  };

  const remove = async (m) => {
    if (!(await confirm({ title: 'Quitar del colegio', body: `${m.email} ya no podrá entrar a este colegio. Sus grupos se conservan.`, ok: 'Quitar', danger: true }))) return;
    const { error } = await supabase.from('school_members').delete().match({ school_id: cloud.schoolId, user_id: m.user_id });
    if (error) return toast('No se pudo quitar');
    load();
  };

  return (
    <section className="card">
      <h2 className="h2">Equipo</h2>
      {usage && (
        <p className="muted">
          Docentes: <b>{usage.teachers}</b>{usage.pending ? ` + ${usage.pending} invitado${usage.pending === 1 ? '' : 's'}` : ''} de <b>{usage.max}</b> · Estudiantes: <b>{usage.students}</b> de <b>{usage.max_students}</b> · Plan {usage.plan === 'free' ? 'Gratis' : usage.plan}
          {' '}<button className="link small" onClick={() => setPlans(true)}>{isOwner ? 'Cambiar plan' : 'Ver planes'}</button>
        </p>
      )}
      {members === null ? (
        <p className="muted">Cargando…</p>
      ) : (
        <ul className="list card flush">
          {members.map((m) => (
            <li key={m.user_id} className="row">
              <div className="grow">
                <div className="name">{m.email}</div>
                <div className="sub muted">{ROLE[m.role]}{m.role === 'teacher' ? ` · ${m.group_ids.length} ${m.group_ids.length === 1 ? 'grupo' : 'grupos'}` : ''}</div>
              </div>
              {m.role === 'teacher' && <button className="btn small" onClick={() => setEditing(m)}>Grupos</button>}
              {m.role === 'teacher' && <button className="btn small" onClick={() => setEditingSubj(m)}>Materias</button>}
              {m.role !== 'owner' && m.email !== cloud.email && <button className="btn small danger ghost" onClick={() => remove(m)}>Quitar</button>}
            </li>
          ))}
        </ul>
      )}
      {invites.length > 0 && (
        <>
          <h3 className="h3" style={{ marginTop: 14 }}>Invitaciones pendientes</h3>
          <ul className="list card flush">
            {invites.map((v) => (
              <li key={v.id} className="row">
                <div className="grow">
                  <div className="name">{v.label || 'Docente invitado'}</div>
                  <div className="sub muted">Vence el {dateFmt(v.expires_at)}</div>
                </div>
                <button className="btn small danger ghost" onClick={() => revoke(v)}>Quitar</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <form onSubmit={invite} style={{ marginTop: 14 }}>
        <h3 className="h3">Invitar a un docente</h3>
        <p className="muted">Crea un enlace y compártelo. El docente crea su contraseña y entra a este mismo colegio; puede crear sus propios grupos o trabajar los que le compartas.</p>
        <Field label="¿Quién es? (opcional)" hint="Solo para que lo reconozcas en la lista."><input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Ej: Profe Marta" /></Field>
        {state.groups.length > 0 && (
          <div className="field">
            <span className="lbl">Compartirle estos grupos (opcional)</span>
            {state.groups.map((g) => (
              <label key={g.id} className="check">
                <input type="checkbox" checked={picked.has(g.id)} onChange={() => { const n = new Set(picked); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); setPicked(n); }} /> {g.name}
              </label>
            ))}
          </div>
        )}
        {full ? (
          <div className="alert">Llegaste al límite de docentes de tu plan. <button type="button" className="link" onClick={() => setPlans(true)}>Ver planes</button></div>
        ) : (
          <button className="btn primary" disabled={busy}>{busy ? 'Creando…' : 'Crear enlace de invitación'}</button>
        )}
      </form>
      {editing && <GroupsSheet member={editing} schoolId={cloud.schoolId} groups={state.groups} onClose={() => { setEditing(null); load(); }} onChange={() => {}} />}
      {editingSubj && <SubjectsSheet member={editingSubj} schoolId={cloud.schoolId} groups={state.groups} subjects={state.subjects} onClose={() => setEditingSubj(null)} />}
      {link && <LinkSheet link={link} school={cloud.schoolName} onClose={() => setLink('')} />}
      {plans && <PlansSheet usage={usage} isOwner={isOwner} schoolId={cloud.schoolId} onClose={() => setPlans(false)} />}
    </section>
  );
}
