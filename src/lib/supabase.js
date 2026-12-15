import { createClient } from '@supabase/supabase-js';

// Estas dos variables son PÚBLICAS por diseño (URL y llave anon/publishable).
// La seguridad la dan el inicio de sesión y las políticas RLS. NUNCA pongas aquí la service_role.
const url = process.env.REACT_APP_SUPABASE_URL;
const key = process.env.REACT_APP_SUPABASE_ANON_KEY;

export const cloudEnabled = Boolean(url && key);

// Si el enlace del correo es de invitación o de recuperar contraseña, hay que pedir una contraseña nueva.
// Se lee antes de que supabase-js limpie la URL.
export const urlFlow = (() => {
  try {
    const m = /[#&?]type=(invite|recovery)/.exec(window.location.hash + window.location.search);
    return m ? m[1] : null;
  } catch (e) { return null; }
})();

export const supabase = cloudEnabled
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  : null;
