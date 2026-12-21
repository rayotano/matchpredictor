/* ============================================================
   CONFIGURACIÓN SUPABASE (compartida por todas las páginas)
   Reemplaza estos valores con los tuyos en:
   supabase.com → tu proyecto → Settings → API
   ============================================================ */
const SUPABASE_URL = 'https://lrrcpyqphnxyzirfgyzq.supabase.co';
const SUPABASE_KEY = 'sb_publishable_gyC4JtldOz-2yitHUIIFUg_kgqVly4U';

const { createClient } = supabase;

// El token de sesión (ver sesion.js) viaja en cada consulta para que el servidor sepa quién eres.
// No se usa Supabase Auth, así que no se guarda ni se renueva ninguna sesión de supabase-js.
const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: (typeof MP_cabecerasSesion === 'function') ? MP_cabecerasSesion() : {} }
});
