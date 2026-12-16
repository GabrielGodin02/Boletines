// Edge Function: invitar o agregar un docente/administrador a un colegio.
// Es la ÚNICA pieza que usa la llave service_role, y esa llave vive solo aquí (secreto de Supabase),
// nunca en el navegador ni en las variables de Vercel.
//
// Despliegue:  supabase functions deploy invite-member
// Secretos:    supabase secrets set ALLOWED_ORIGIN=https://tu-app.vercel.app
// (SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY ya los inyecta Supabase.)

import { createClient } from 'npm:@supabase/supabase-js@2';

// Orígenes permitidos: el sitio de producción + los que se agreguen en el secreto ALLOWED_ORIGIN (separados por coma).
// Se normalizan (sin barra final) para que "https://sitio.app/" también funcione.
const DEFAULT_ORIGIN = 'https://boletines-three.vercel.app';
const norm = (u: string) => u.trim().replace(/\/+$/, '');
const ORIGINS = [DEFAULT_ORIGIN, ...(Deno.env.get('ALLOWED_ORIGIN') ?? '').split(',')].map(norm).filter(Boolean);
const ALLOWED_ORIGIN = ORIGINS.find((o) => o !== DEFAULT_ORIGIN) ?? DEFAULT_ORIGIN; // a dónde vuelve el enlace de la invitación
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && ORIGINS.includes(norm(origin)) ? origin : 'null',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405, origin);

  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return json({ error: 'No autenticado' }, 401, origin);

  // 1) Cliente con el JWT de quien llama: sus permisos pasan por RLS/funciones
  const asCaller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: u, error: uerr } = await asCaller.auth.getUser();
  if (uerr || !u.user) return json({ error: 'Sesión inválida' }, 401, origin);

  // 2) Validar entrada
  let body: { school_id?: string; email?: string; role?: string; group_ids?: string[] };
  try { body = await req.json(); } catch { return json({ error: 'JSON inválido' }, 400, origin); }
  const email = String(body.email ?? '').trim().toLowerCase();
  const role = body.role === 'admin' ? 'admin' : 'teacher'; // nunca 'owner'
  const groups = Array.isArray(body.group_ids) ? body.group_ids.slice(0, 50) : [];
  if (!UUID.test(String(body.school_id)) || !EMAIL.test(email) || email.length > 254 || !groups.every((g) => UUID.test(String(g))))
    return json({ error: 'Datos inválidos' }, 400, origin);

  // 3) ¿Quien llama es admin de ESE colegio? (usa la función is_admin con su propio JWT)
  const { data: isAdmin, error: aerr } = await asCaller.rpc('is_admin', { p_school: body.school_id });
  if (aerr || isAdmin !== true) return json({ error: 'No tienes permiso en este colegio' }, 403, origin);

  // 4) Recién ahora se usa la llave privilegiada
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Los grupos deben pertenecer al colegio indicado
  if (groups.length) {
    const { data: ok } = await admin.from('groups').select('id').eq('school_id', body.school_id!).in('id', groups);
    if ((ok?.length ?? 0) !== groups.length) return json({ error: 'Grupo no válido' }, 400, origin);
  }

  // Invitar (crea el usuario y envía el correo) o reutilizar si ya existe
  let userId: string | undefined;
  const invited = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: ALLOWED_ORIGIN || undefined });
  if (invited.data?.user) userId = invited.data.user.id;
  else {
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    userId = list?.users.find((x) => x.email?.toLowerCase() === email)?.id;
  }
  if (!userId) {
    const m = String(invited.error?.message ?? '');
    const msg = /rate limit/i.test(m)
      ? 'Se enviaron muchos correos seguidos. Espera un rato e inténtalo de nuevo (o configura un SMTP propio en Supabase).'
      : 'No se pudo invitar. Revisa que el correo esté bien escrito.';
    return json({ error: msg }, 400, origin);
  }

  const { error: merr } = await admin
    .from('school_members')
    .upsert({ school_id: body.school_id, user_id: userId, role }, { onConflict: 'school_id,user_id', ignoreDuplicates: true });
  if (merr) return json({ error: 'No se pudo agregar al colegio' }, 400, origin);

  if (groups.length) {
    const { error: gerr } = await admin
      .from('group_teachers')
      .upsert(groups.map((g) => ({ group_id: g, school_id: body.school_id, user_id: userId })), { onConflict: 'group_id,user_id', ignoreDuplicates: true });
    if (gerr) return json({ error: 'No se pudo asignar los grupos' }, 400, origin);
  }

  return json({ ok: true }, 200, origin);
});
