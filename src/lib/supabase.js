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

// Enlace de invitación de un docente: https://app/#invitacion=<64 hex>. Se guarda y se quita de la barra de direcciones.
const INVITE_KEY = 'boletines.invite';
export const getInvite = () => { try { return localStorage.getItem(INVITE_KEY) || ''; } catch (e) { return ''; } };
export const clearInvite = () => { try { localStorage.removeItem(INVITE_KEY); } catch (e) { /* nada */ } };
(() => {
  try {
    const m = /[#&?]invitacion=([0-9a-f]{64})/.exec(window.location.hash + window.location.search);
    if (m) {
      localStorage.setItem(INVITE_KEY, m[1]);
      window.history.replaceState(null, '', window.location.pathname);
    }
  } catch (e) { /* nada */ }
})();

export const supabase = cloudEnabled
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  : null;
