// Edge Function: un docente se une a un colegio con el enlace de invitación y crea su contraseña.
// Se despliega SIN verify_jwt (quien llega aún no tiene cuenta). La seguridad la da el token secreto
// de un solo uso (en la base solo existe su hash). La llave service_role vive solo aquí.
import { createClient } from 'npm:@supabase/supabase-js@2';

const DEFAULT_ORIGIN = 'https://boletines-three.vercel.app';
const norm = (u: string) => u.trim().replace(/\/+$/, '');
const ORIGINS = [DEFAULT_ORIGIN, ...(Deno.env.get('ALLOWED_ORIGIN') ?? '').split(',')].map(norm).filter(Boolean);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN = /^[0-9a-f]{64}$/;

const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && ORIGINS.includes(norm(origin)) ? origin : 'null',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});
const json = (b: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors(origin), 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405, origin);

  let body: { token?: string; email?: string; password?: string };
  try { body = await req.json(); } catch { return json({ error: 'Datos inválidos' }, 400, origin); }
  const token = String(body.token ?? '');
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  if (!TOKEN.test(token)) return json({ error: 'El enlace no es válido.' }, 400, origin);
  if (!EMAIL.test(email) || email.length > 254) return json({ error: 'Revisa el correo.' }, 400, origin);
  if (password.length < 8 || password.length > 72) return json({ error: 'La contraseña debe tener entre 8 y 72 caracteres.' }, 400, origin);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1) ¿El enlace sirve todavía? (no se crea nada si no)
  const { data: peek } = await admin.rpc('peek_invite', { p_token: token });
  if (!peek || peek.length === 0) return json({ error: 'Este enlace ya se usó o venció. Pídele uno nuevo al administrador.' }, 410, origin);

  // 2) Crear la cuenta (correo ya confirmado: quien tiene el enlace fue invitado a propósito)
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) {
    const m = String(created.error?.message ?? '');
    if (/already|registered|exists/i.test(m))
      return json({ error: 'Ese correo ya tiene cuenta. Inicia sesión con él y vuelve a abrir este enlace.', code: 'EXISTS' }, 409, origin);
    return json({ error: 'No se pudo crear la cuenta. Revisa el correo y la contraseña.' }, 400, origin);
  }

  // 3) Unirla al colegio; si falla, no se deja una cuenta huérfana
  const { error: rerr } = await admin.rpc('redeem_invite', { p_token: token, p_user: created.data.user.id });
  if (rerr) {
    await admin.auth.admin.deleteUser(created.data.user.id);
    const m = String(rerr.message ?? '');
    if (/LIMITE_DOCENTES/.test(m)) return json({ error: 'El colegio alcanzó su límite de docentes. Avísale al administrador.' }, 409, origin);
    return json({ error: 'Este enlace ya se usó o venció. Pídele uno nuevo al administrador.' }, 410, origin);
  }
  return json({ ok: true }, 200, origin);
});
