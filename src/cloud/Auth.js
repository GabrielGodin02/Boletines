import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Field } from '../ui';
import { resizeImage } from '../lib/images';

const back = () => window.location.origin + window.location.pathname;

const msg = (e) => {
  const m = (e && e.message) || '';
  if (/invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/email not confirmed/i.test(m)) return 'Primero confirma tu correo: te enviamos un enlace.';
  if (/already registered|already been registered/i.test(m)) return 'Ese correo ya tiene cuenta. Inicia sesión.';
  if (/password should be at least/i.test(m)) return 'La contraseña debe tener al menos 8 caracteres.';
  if (/rate limit|too many/i.test(m)) return 'Demasiados intentos. Espera unos minutos.';
  if (/failed to fetch|network/i.test(m)) return 'Sin conexión. Revisa tu internet.';
  return m || 'Algo salió mal. Intenta de nuevo.';
};

function Shell({ title, sub, children }) {
  return (
    <div className="auth-wrap">
      <div className="auth card">
        <div className="auth-logo" aria-hidden="true">B</div>
        <h1 className="h2">{title}</h1>
        {sub && <p className="muted" style={{ marginBottom: 14 }}>{sub}</p>}
        {children}
      </div>
    </div>
  );
}

export function AuthScreen({ initialMode = 'login', note }) {
  const [mode, setMode] = useState(initialMode); // login | signup | forgot
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setInfo(''); setBusy(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else if (mode === 'signup') {
        if (password.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: back() } });
        if (error) throw error;
        if (!data.session) setInfo('Listo. Te enviamos un correo: abre el enlace para confirmar tu cuenta y luego inicia sesión.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: back() });
        if (error) throw error;
        setInfo('Si el correo existe, te enviamos un enlace para crear una contraseña nueva.');
      }
    } catch (e2) { setErr(msg(e2)); }
    setBusy(false);
  };

  const titles = { login: 'Iniciar sesión', signup: 'Crear cuenta', forgot: 'Recuperar contraseña' };
  return (
    <Shell title={titles[mode]} sub="Boletines escolares">
      <form onSubmit={submit}>
        <Field label="Correo">
          <input type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {mode !== 'forgot' && (
          <Field label="Contraseña" hint={mode === 'signup' ? 'Mínimo 8 caracteres.' : undefined}>
            <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'signup' ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        )}
        {err && <p className="alert" role="alert">{err}</p>}
        {info && <p className="note-ok" role="status">{info}</p>}
        <button className="btn primary block-btn" disabled={busy}>{busy ? 'Un momento…' : titles[mode]}</button>
      </form>
      <div className="auth-links">
        {mode !== 'login' && <button className="link" onClick={() => { setMode('login'); setErr(''); setInfo(''); }}>Ya tengo cuenta</button>}
        {mode === 'login' && <button className="link" onClick={() => { setMode('signup'); setErr(''); setInfo(''); }}>Crear cuenta</button>}
        {mode === 'login' && <button className="link" onClick={() => { setMode('forgot'); setErr(''); setInfo(''); }}>Olvidé mi contraseña</button>}
      </div>
      {note ? <p className="hint center" style={{ marginTop: 14 }}>{note}</p> : <p className="hint center" style={{ marginTop: 14 }}>¿Te invitaron a un colegio? Abre el enlace que te compartió el administrador.</p>}
    </Shell>
  );
}

// Después de abrir un enlace de invitación o de recuperación
export function SetPassword({ onDone }) {
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (p1.length < 8) return setErr('La contraseña debe tener al menos 8 caracteres.');
    if (p1 !== p2) return setErr('Las contraseñas no coinciden.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: p1 });
    setBusy(false);
    if (error) return setErr(msg(error));
    onDone();
  };
  return (
    <Shell title="Crea tu contraseña" sub="La usarás para entrar la próxima vez.">
      <form onSubmit={submit}>
        <Field label="Contraseña nueva"><input type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} /></Field>
        <Field label="Repite la contraseña"><input type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} /></Field>
        {err && <p className="alert" role="alert">{err}</p>}
        <button className="btn primary block-btn" disabled={busy}>Guardar y entrar</button>
      </form>
    </Shell>
  );
}

const LAST = 'boletines.school';

// El docente abre el enlace de invitación: solo pone su correo y crea su contraseña
export function JoinScreen({ token, onJoined, onDiscard }) {
  const [school, setSchool] = useState(undefined); // undefined = cargando, null = enlace inválido
  const [email, setEmail] = useState('');
  const [p1, setP1] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [login, setLogin] = useState(false);

  useEffect(() => {
    let off = false;
    supabase.rpc('peek_invite', { p_token: token }).then(({ data, error }) => {
      if (off) return;
      setSchool(!error && data && data.length ? data[0].school_name : null);
    });
    return () => { off = true; };
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (p1.length < 8) return setErr('La contraseña debe tener al menos 8 caracteres.');
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('join-invite', { body: { token, email: email.trim(), password: p1 } });
      let body = data;
      if (error && error.context && typeof error.context.json === 'function') { try { body = await error.context.json(); } catch (x) { /* nada */ } }
      if (error || (body && body.error)) {
        if (body && body.code === 'EXISTS') { setLogin(true); setBusy(false); return; }
        throw new Error((body && body.error) || 'No se pudo unir. Intenta de nuevo.');
      }
      onJoined(); // el enlace ya se usó: se olvida antes de iniciar sesión
      const r = await supabase.auth.signInWithPassword({ email: email.trim(), password: p1 });
      if (r.error) throw r.error;
    } catch (e2) { setErr(msg(e2)); }
    setBusy(false);
  };

  if (school === undefined) return <Shell title="Cargando…" />;
  if (school === null)
    return (
      <Shell title="Enlace no válido" sub="Este enlace ya se usó o venció. Pídele al administrador de tu colegio uno nuevo.">
        <button className="btn primary block-btn" onClick={onDiscard}>Entendido</button>
      </Shell>
    );
  if (login) return <AuthScreen note={`Inicia sesión con tu cuenta para unirte a “${school}”.`} />;
  return (
    <Shell title={`Únete a ${school}`} sub="Escribe tu correo y crea una contraseña. El colegio ya está configurado: solo ingresas tus grupos y notas.">
      <form onSubmit={submit}>
        <Field label="Tu correo"><input type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Crea una contraseña" hint="Mínimo 8 caracteres."><input type="password" autoComplete="new-password" required minLength={8} value={p1} onChange={(e) => setP1(e.target.value)} /></Field>
        {err && <p className="alert" role="alert">{err}</p>}
        <button className="btn primary block-btn" disabled={busy}>{busy ? 'Un momento…' : 'Unirme y entrar'}</button>
      </form>
      <div className="auth-links"><button className="link" onClick={() => setLogin(true)}>Ya tengo cuenta</button></div>
    </Shell>
  );
}

// Elegir (o crear) el colegio con el que se trabaja
export function SchoolGate({ session, onOpen, onSignOut, hasLocalData }) {
  const [list, setList] = useState(null);
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  const [logo, setLogo] = useState('');
  const [info, setInfo] = useState('Resolución de aprobación No. ___\nDANE ___ · NIT ___\nDirección · Ciudad');
  const [color, setColor] = useState('#0f766e');
  const [rector, setRector] = useState('');
  const [importLocal, setImportLocal] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    (async () => {
      const { data, error } = await supabase.from('school_members').select('school_id, role, schools(name)').eq('user_id', session.user.id);
      if (off) return;
      if (error) return setErr(msg(error));
      const rows = data.map((r) => ({ id: r.school_id, role: r.role, name: r.schools ? r.schools.name : 'Colegio' }));
      setList(rows);
      let last = null;
      try { last = localStorage.getItem(LAST); } catch (e) { /* nada */ }
      const pick = rows.length === 1 ? rows[0] : rows.find((r) => r.id === last);
      if (pick) onOpen(pick);
    })();
    return () => { off = true; };
    // eslint-disable-next-line
  }, [session.user.id]);

  const create = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) return;
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('create_school', { p_name: name.trim() });
    setBusy(false);
    if (error) return setErr(msg(error));
    onOpen({ id: data, role: 'owner', name: name.trim(), importLocal: hasLocalData && importLocal, setup: { logo, info, color, rector: rector.trim() } });
  };
  const pickLogo = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try { setLogo(await resizeImage(f, { max: 700, type: 'image/webp', quality: 0.92, trim: true })); } catch (er) { setErr(er.message); }
  };

  const open = (r) => { try { localStorage.setItem(LAST, r.id); } catch (e) { /* nada */ } onOpen(r); };

  if (err && !list) return <Shell title="No se pudo cargar"><p className="alert">{err}</p><button className="btn" onClick={onSignOut}>Salir</button></Shell>;
  if (!list) return <Shell title="Cargando…" />;
  return (
    <Shell title={list.length ? 'Elige tu colegio' : 'Crea tu colegio'} sub={session.user.email}>
      {list.length > 0 && (
        <ul className="list card flush" style={{ marginBottom: 14 }}>
          {list.map((r) => (
            <li key={r.id}>
              <button className="row btn-row" onClick={() => open(r)}>
                <div className="grow"><div className="name">{r.name}</div><div className="sub muted">{r.role === 'teacher' ? 'Docente' : r.role === 'owner' ? 'Propietario' : 'Administrador'}</div></div>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={create}>
        {list.length > 0 && <h3 className="h3">O crea otro colegio</h3>}
        <div className="logo-pick">
          <div className="logo-box">{logo ? <img src={logo} alt="Logo del colegio" /> : <span className="muted">Sin logo</span>}</div>
          <div className="stack">
            <label className="btn small">{logo ? 'Cambiar logo' : 'Subir logo'}<input type="file" accept="image/*" hidden onChange={pickLogo} /></label>
            {logo && <button type="button" className="btn small ghost" onClick={() => setLogo('')}>Quitar</button>}
          </div>
        </div>
        <Field label="Nombre de la institución">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej: Colegio San José" />
        </Field>
        <Field label="Datos bajo el nombre" hint="Una línea por dato: resolución, DANE, NIT, dirección, teléfono…">
          <textarea rows={3} value={info} onChange={(e) => setInfo(e.target.value)} />
        </Field>
        <div className="two">
          <Field label="Rector(a)"><input value={rector} onChange={(e) => setRector(e.target.value)} placeholder="Nombre completo" /></Field>
          <Field label="Color de los boletines"><input type="color" className="color" value={color} onChange={(e) => setColor(e.target.value)} /></Field>
        </div>
        {hasLocalData && (
          <label className="check"><input type="checkbox" checked={importLocal} onChange={(e) => setImportLocal(e.target.checked)} /> Importar los datos que ya tengo guardados en este dispositivo</label>
        )}
        {err && <p className="alert" role="alert">{err}</p>}
        <button className="btn primary block-btn" disabled={busy || name.trim().length < 2}>Crear colegio</button>
      </form>
      {!list.length && <p className="hint center" style={{ marginTop: 12 }}>Si tu colegio ya existe, pídele a su administrador que te invite con tu correo.</p>}
      <div className="auth-links"><button className="link" onClick={onSignOut}>Cerrar sesión</button></div>
    </Shell>
  );
}
