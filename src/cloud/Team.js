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

export default function Team() {
  const cloud = useCloud();
  const { state } = useStore();
  const { confirm, toast } = useUI();
  const [members, setMembers] = useState(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('teacher');
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('list_members', { p_school: cloud.schoolId });
    if (error) return toast('No se pudo cargar el equipo');
    setMembers(data);
  }, [cloud.schoolId, toast]);
  useEffect(() => { load(); }, [load]);

  const invite = async (e) => {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('invite-member', {
      body: { school_id: cloud.schoolId, email: email.trim(), role, group_ids: [...picked] },
    });
    setBusy(false);
    if (error || (data && data.error)) return toast((data && data.error) || 'No se pudo invitar. Revisa el correo.');
    toast('Invitación enviada');
    setEmail(''); setPicked(new Set());
    load();
  };

  const remove = async (m) => {
    if (!(await confirm({ title: 'Quitar del colegio', body: `${m.email} ya no podrá entrar a este colegio.`, ok: 'Quitar', danger: true }))) return;
    const { error } = await supabase.from('school_members').delete().match({ school_id: cloud.schoolId, user_id: m.user_id });
    if (error) return toast('No se pudo quitar');
    load();
  };

  return (
    <section className="card">
      <h2 className="h2">Equipo</h2>
      <p className="muted">Invita a otros docentes. Cada docente solo ve los grupos que le asignes.</p>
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
              {m.role !== 'owner' && m.email !== cloud.email && <button className="btn small danger ghost" onClick={() => remove(m)}>Quitar</button>}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={invite} style={{ marginTop: 14 }}>
        <Field label="Invitar por correo"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="docente@correo.com" /></Field>
        <Field label="Rol">
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="teacher">Docente (solo sus grupos)</option>
            <option value="admin">Administrador (todo el colegio)</option>
          </select>
        </Field>
        {role === 'teacher' && state.groups.length > 0 && (
          <div className="field">
            <span className="lbl">Grupos que podrá ver</span>
            {state.groups.map((g) => (
              <label key={g.id} className="check">
                <input type="checkbox" checked={picked.has(g.id)} onChange={() => { const n = new Set(picked); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); setPicked(n); }} /> {g.name}
              </label>
            ))}
          </div>
        )}
        <button className="btn primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar invitación'}</button>
      </form>
      {editing && <GroupsSheet member={editing} schoolId={cloud.schoolId} groups={state.groups} onClose={() => { setEditing(null); load(); }} onChange={() => {}} />}
    </section>
  );
}
