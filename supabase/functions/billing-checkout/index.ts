// Edge Function: crea un pedido y devuelve el enlace de pago firmado de Wompi (Web Checkout).
// Solo el PROPIETARIO del colegio puede pagar. El precio sale de la tabla `plans`, nunca del cliente.
// Secretos (Supabase → Edge Functions → Secrets): WOMPI_PUBLIC_KEY, WOMPI_INTEGRITY_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2';

const DEFAULT_ORIGIN = 'https://boletines-three.vercel.app';
const norm = (u: string) => u.trim().replace(/\/+$/, '');
const ORIGINS = [DEFAULT_ORIGIN, ...(Deno.env.get('ALLOWED_ORIGIN') ?? '').split(',')].map(norm).filter(Boolean);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && ORIGINS.includes(norm(origin)) ? origin : 'null',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});
const json = (b: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors(origin), 'Content-Type': 'application/json' } });
const sha256 = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405, origin);
  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return json({ error: 'No autenticado' }, 401, origin);
  if (!origin || !ORIGINS.includes(norm(origin))) return json({ error: 'Origen no permitido' }, 403, origin);

  const pub = Deno.env.get('WOMPI_PUBLIC_KEY');
  const secret = Deno.env.get('WOMPI_INTEGRITY_SECRET');
  if (!pub || !secret) return json({ error: 'Los pagos todavía no están activados. Inténtalo más tarde.' }, 503, origin);

  const asCaller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data: u } = await asCaller.auth.getUser();
  if (!u?.user) return json({ error: 'Sesión inválida' }, 401, origin);

  let body: { school_id?: string; plan?: string };
  try { body = await req.json(); } catch { return json({ error: 'Datos inválidos' }, 400, origin); }
  if (!UUID.test(String(body.school_id)) || !/^[a-z]{3,12}$/.test(String(body.plan))) return json({ error: 'Datos inválidos' }, 400, origin);

  // ¿Es propietario de ese colegio? (consulta con su propio JWT: pasa por RLS)
  const { data: mem } = await asCaller.from('school_members').select('role').eq('school_id', body.school_id).eq('user_id', u.user.id).maybeSingle();
  if (!mem || mem.role !== 'owner') return json({ error: 'Solo el propietario del colegio puede cambiar el plan.' }, 403, origin);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: plan } = await admin.from('plans').select('id, price_cop').eq('id', body.plan).maybeSingle();
  if (!plan || plan.price_cop <= 0) return json({ error: 'Plan no válido' }, 400, origin);

  const reference = 'BOL-' + crypto.randomUUID();
  const { error: oerr } = await admin.from('orders').insert({
    school_id: body.school_id, plan: plan.id, amount_cop: plan.price_cop, reference, created_by: u.user.id,
  });
  if (oerr) return json({ error: 'No se pudo crear el pedido' }, 500, origin);

  const cents = plan.price_cop * 100;
  const signature = await sha256(`${reference}${cents}COP${secret}`);
  const q = new URLSearchParams({
    'public-key': pub, currency: 'COP', 'amount-in-cents': String(cents), reference,
    'signature:integrity': signature, 'redirect-url': norm(origin) + '/?pago=ok',
  });
  return json({ url: 'https://checkout.wompi.co/p/?' + q.toString() }, 200, origin);
});
