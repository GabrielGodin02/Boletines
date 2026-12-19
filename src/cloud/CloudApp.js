import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, urlFlow, getInvite, clearInvite } from '../lib/supabase';
import { StoreProvider, useStore, defaultState, KEY, mergeState } from '../store';
import { useUI } from '../ui';
import { AuthScreen, JoinScreen, SetPassword, SchoolGate } from './Auth';
import { loadSchool, loadPhotos, createSyncer } from './sync';
import { remapIds } from './map';

const CloudCtx = createContext(null);
export const useCloud = () => useContext(CloudCtx); // null cuando la app corre en modo local

const Splash = ({ text }) => (
  <div className="auth-wrap"><div className="auth card"><div className="auth-logo" aria-hidden="true">B</div><p className="center muted">{text}</p></div></div>
);

function readLocal() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = mergeState(defaultState(), JSON.parse(raw));
    return s.groups.length || s.students.length ? s : null;
  } catch (e) { return null; }
}

// Piezas que necesitan el store ya montado: descarga de fotos, actualizar, avisos
function CloudInner({ syncer, bus, school, session, onSwitch, status, children }) {
  const { state, replace, update } = useStore();
  const { toast } = useUI();
  const stateRef = useRef(state);
  stateRef.current = state;
  const photoJob = useRef(0);

  const startPhotos = useCallback((st) => {
    const job = ++photoJob.current;
    loadPhotos(
      supabase,
      st.students,
      (batch) => {
        syncer.notePhotos(batch);
        update((s) => ({ ...s, students: s.students.map((x) => (batch[x.id] ? { ...x, photo: batch[x.id] } : x)) }), { silent: true });
      },
      () => job !== photoJob.current
    );
  }, [syncer, update]);

  const pull = useCallback(async () => {
    await syncer.flushNow();
    const fresh = await loadSchool(supabase, school.id, defaultState(), school.role !== 'teacher');
    fresh.ui = stateRef.current.ui;
    syncer.reset(fresh);
    replace(fresh, { silent: true });
    startPhotos(fresh);
  }, [syncer, school.id, replace, startPhotos]);

  useEffect(() => {
    bus.current.forbidden = async (m, revert) => { toast(m); if (revert) { try { await pull(); } catch (e) { /* nada */ } } };
    startPhotos(stateRef.current);
    return () => { photoJob.current++; bus.current.forbidden = null; };
    // eslint-disable-next-line
  }, []);

  // al volver a la app, traer lo más reciente si no hay cambios sin guardar
  useEffect(() => {
    let last = Date.now();
    const onVis = () => {
      if (document.visibilityState === 'visible' && Date.now() - last > 60000 && !syncer.hasPending()) {
        last = Date.now();
        pull().catch(() => {});
      }
    };
    const onUnload = (e) => { if (syncer.hasPending()) { e.preventDefault(); e.returnValue = ''; } };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('beforeunload', onUnload);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('beforeunload', onUnload); };
  }, [syncer, pull]);

  const value = useMemo(
    () => ({
      schoolId: school.id, schoolName: school.name, role: school.role, isAdmin: school.role !== 'teacher',
      email: session.user.email, status, pull, onSwitch, sb: supabase,
      // null = cabe; texto = mensaje de por qué no
      checkStudents: async (n) => {
        const { data, error } = await supabase.rpc('student_usage', { p_school: school.id });
        if (error || !data) return null;
        return data.students + n > data.max
          ? `El colegio llegó al límite de estudiantes de su plan (${data.students} de ${data.max}). El propietario puede cambiar de plan en Colegio › Equipo.`
          : null;
      },
      signOut: async () => { await syncer.flushNow(); await supabase.auth.signOut(); },
    }),
    [school, session, status, pull, onSwitch, syncer]
  );
  return <CloudCtx.Provider value={value}>{children}</CloudCtx.Provider>;
}

function CloudSchool({ school, session, onSwitch, children }) {
  const [init, setInit] = useState(null);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState('saved');
  const bus = useRef({});

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const cloud = await loadSchool(supabase, school.id, defaultState(), school.role !== 'teacher');
        let initial = cloud;
        let imported = false;
        if (school.importLocal) {
          const local = readLocal();
          if (local) {
            const mapped = remapIds(local, () => crypto.randomUUID());
            initial = { ...mapped, school: { ...mapped.school, name: cloud.school.name, logoPath: '' }, ui: mapped.ui };
            imported = true;
          }
        }
        if (school.setup) {
          // datos del formulario de creación: se aplican al colegio recién creado y se suben
          const st = school.setup;
          initial = { ...initial, school: { ...initial.school, logo: st.logo || initial.school.logo, info: st.info, color: st.color, rector: st.rector || initial.school.rector } };
          imported = true;
        }
        if (!off) setInit({ cloud, initial, imported });
      } catch (e) { if (!off) setErr((e && e.message) || 'No se pudo cargar el colegio.'); }
    })();
    return () => { off = true; };
  }, [school.id, school.importLocal, school.setup]);

  const syncer = useMemo(
    () => init && createSyncer({
      sb: supabase, schoolId: school.id, isAdmin: school.role !== 'teacher', state: init.cloud,
      onStatus: (s) => setStatus(s),
      onForbidden: (m, r) => bus.current.forbidden && bus.current.forbidden(m, r),
    }),
    [init, school.id, school.role]
  );

  // datos importados del dispositivo: el sincronizador los compara contra la nube (vacía) y los sube
  useEffect(() => { if (syncer && init && init.imported) syncer.schedule(init.initial); }, [syncer, init]);

  if (err) return <Splash text={err} />;
  if (!init || !syncer) return <Splash text="Cargando tu colegio…" />;
  return (
    <StoreProvider initial={init.initial} syncer={syncer}>
      <CloudInner syncer={syncer} bus={bus} school={school} session={session} onSwitch={onSwitch} status={status}>
        {children}
      </CloudInner>
    </StoreProvider>
  );
}

export default function CloudRoot({ children }) {
  const [session, setSession] = useState(undefined);
  const [needPassword, setNeedPassword] = useState(Boolean(urlFlow));
  const [school, setSchool] = useState(null);
  const [invite, setInvite] = useState(getInvite());
  const [joinErr, setJoinErr] = useState('');

  // Con sesión iniciada y un enlace de invitación pendiente: unirse al colegio
  useEffect(() => {
    if (!session || !invite) return undefined;
    let off = false;
    supabase.rpc('accept_invite', { p_token: invite }).then(({ data, error }) => {
      if (off) return;
      clearInvite();
      setInvite('');
      if (!error && data) { try { localStorage.setItem('boletines.school', data); } catch (e) { /* nada */ } return; }
      const m = (error && error.message) || '';
      if (/YA_ES_MIEMBRO/.test(m)) return;
      setJoinErr(/LIMITE_DOCENTES/.test(m) ? 'El colegio alcanzó su límite de docentes. Avísale al administrador.' : 'Este enlace ya se usó o venció. Pídele uno nuevo al administrador.');
    });
    return () => { off = true; };
  }, [session, invite]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setNeedPassword(true);
      if (event === 'SIGNED_OUT') setSchool(null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const hasLocal = useMemo(() => Boolean(readLocal()), []);

  if (session === undefined) return <Splash text="Cargando…" />;
  if (!session) return invite ? <JoinScreen token={invite} onJoined={() => { clearInvite(); setInvite(''); }} onDiscard={() => { clearInvite(); setInvite(''); }} /> : <AuthScreen />;
  if (invite) return <Splash text="Uniéndote al colegio…" />;
  if (joinErr) return <Splash text={joinErr} />;
  if (needPassword) return <SetPassword onDone={() => { setNeedPassword(false); window.history.replaceState(null, '', window.location.pathname); }} />;
  if (!school) return <SchoolGate session={session} hasLocalData={hasLocal} onOpen={setSchool} onSignOut={() => supabase.auth.signOut()} />;
  return (
    <CloudSchool key={school.id} school={school} session={session} onSwitch={() => { try { localStorage.removeItem('boletines.school'); } catch (e) { /* nada */ } setSchool(null); }}>
      {children}
    </CloudSchool>
  );
}
