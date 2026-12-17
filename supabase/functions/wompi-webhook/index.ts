// Edge Function: recibe los eventos de Wompi. Se despliega SIN verify_jwt (la llama Wompi);
// la autenticidad se comprueba con el checksum SHA-256 y el "secreto de eventos" (WOMPI_EVENTS_SECRET).
// Solo un pago APROBADO cuyo monto coincide con el pedido activa el plan (idempotente).
import { createClient } from 'npm:@supabase/supabase-js@2';

const sha256 = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const same = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
};
const pick = (o: any, path: string) => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok', { status: 200 });
  const secret = Deno.env.get('WOMPI_EVENTS_SECRET');
  if (!secret) return new Response('not configured', { status: 503 });

  let ev: any;
  try { ev = await req.json(); } catch { return new Response('bad json', { status: 400 }); }
  const props: string[] = ev?.signature?.properties;
  const checksum = String(ev?.signature?.checksum ?? req.headers.get('x-event-checksum') ?? '').toLowerCase();
  if (!Array.isArray(props) || props.length === 0 || props.length > 10 || !checksum || ev.timestamp == null)
    return new Response('invalid', { status: 400 });

  const concat = props.map((p) => String(pick(ev.data, p) ?? '')).join('') + String(ev.timestamp) + secret;
  if (!same(await sha256(concat), checksum)) return new Response('bad signature', { status: 401 });

  const tx = ev?.data?.transaction;
  if (ev.event === 'transaction.updated' && tx?.status === 'APPROVED' && tx.currency === 'COP') {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await admin.rpc('apply_payment', {
      p_wompi_id: String(tx.id), p_reference: String(tx.reference), p_amount: Math.round(Number(tx.amount_in_cents) / 100),
    });
    if (error) return new Response('retry', { status: 500 }); // Wompi reintenta
  }
  return new Response('ok', { status: 200 });
});
