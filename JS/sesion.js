/* ============================================================
   SESIÓN — compartida por todas las páginas
   ------------------------------------------------------------
   Al entrar, la base de datos (función iniciar_sesion) entrega un
   token. Se guarda en el dispositivo (localStorage + cookie de
   respaldo, 1 año) y la app lo manda en cada consulta. El servidor
   es quien decide qué puede hacer cada persona (RLS), así que aquí
   ya no hay contraseñas ni listas de usuarios.

   La sesión se conserva hasta que:
     - cierres sesión, o
     - el administrador elimine tu cuenta.
   Este archivo se carga ANTES que nav.js y que el resto de JS.
   ============================================================ */
(function () {
    const CLAVE = 'fw_usuario_activo';
    const CLAVE_TOKEN = 'mp_token';
    const CLAVE_ADMIN = 'mp_es_admin';
    const COOKIE_USUARIO = 'mp_usuario';
    const COOKIE_TOKEN = 'mp_token';
    const UN_ANIO = 60 * 60 * 24 * 365;

    // Cuentas que pueden entrar pero NO compiten: no salen en la tabla de posiciones.
    // (El servidor también las excluye del ranking por periodo.)
    const CUENTA_ADMIN = 'rayc';
    const FUERA_DE_TABLA = [CUENTA_ADMIN];

    function leerCookie(nombre) {
        const m = document.cookie.split('; ').find(c => c.startsWith(nombre + '='));
        if (!m) return '';
        try { return decodeURIComponent(m.slice(nombre.length + 1)); } catch (e) { return ''; }
    }
    function escribirCookie(nombre, valor) {
        const base = nombre + '=' + encodeURIComponent(valor) + '; path=/; SameSite=Lax';
        document.cookie = valor ? base + '; max-age=' + UN_ANIO : base + '; max-age=0';
    }
    function leer(clave) { try { return localStorage.getItem(clave) || ''; } catch (e) { return ''; } }
    function guardar(clave, valor) { try { localStorage.setItem(clave, valor); } catch (e) { /* ignorar */ } }
    function quitar(clave) { try { localStorage.removeItem(clave); } catch (e) { /* ignorar */ } }

    // Si el navegador borró localStorage pero las cookies siguen, se recupera la sesión
    if (!leer(CLAVE_TOKEN) && leerCookie(COOKIE_TOKEN) && leerCookie(COOKIE_USUARIO)) {
        guardar(CLAVE_TOKEN, leerCookie(COOKIE_TOKEN));
        guardar(CLAVE, leerCookie(COOKIE_USUARIO));
    }
    // Una sesión de la versión anterior (sin token) ya no vale: hay que entrar otra vez
    if (leer(CLAVE) && !leer(CLAVE_TOKEN)) { quitar(CLAVE); quitar(CLAVE_ADMIN); escribirCookie(COOKIE_USUARIO, ''); }
    if (!leer(CLAVE) && leer(CLAVE_TOKEN)) { quitar(CLAVE_TOKEN); escribirCookie(COOKIE_TOKEN, ''); }

    window.MP_token = () => leer(CLAVE_TOKEN);

    // Cabeceras de cada consulta: el token va en X-Client-Info, una cabecera que Supabase
    // siempre admite desde el navegador (así no hace falta tocar ajustes de CORS).
    window.MP_cabecerasSesion = function () {
        const t = leer(CLAVE_TOKEN);
        return t ? { 'X-Client-Info': 'match-predictor mp.' + t } : {};
    };

    // Solo para mostrar u ocultar botones: la seguridad real la comprueba el servidor
    window.MP_esAdmin = () => leer(CLAVE_ADMIN) === '1';
    document.documentElement.classList.toggle('es-admin', window.MP_esAdmin());

    window.MP_apareceEnTabla = function (usuario) {
        return !FUERA_DE_TABLA.includes(String(usuario || '').trim().toLowerCase());
    };

    window.MP_guardarSesion = function (usuario, token, esAdmin) {
        guardar(CLAVE, usuario);
        guardar(CLAVE_TOKEN, token);
        guardar(CLAVE_ADMIN, esAdmin ? '1' : '0');
        escribirCookie(COOKIE_USUARIO, usuario);
        escribirCookie(COOKIE_TOKEN, token);
    };

    window.MP_limpiarSesion = function () {
        [CLAVE, CLAVE_TOKEN, CLAVE_ADMIN].forEach(quitar);
        escribirCookie(COOKIE_USUARIO, '');
        escribirCookie(COOKIE_TOKEN, '');
    };

    // Cierra la sesión aquí y en el servidor (si hay conexión) y vuelve al inicio
    window.MP_cerrarSesion = async function (avisarAlServidor) {
        if (avisarAlServidor !== false && leer(CLAVE_TOKEN) && typeof db !== 'undefined') {
            try { await Promise.race([db.rpc('cerrar_sesion'), new Promise(r => setTimeout(r, 1500))]); } catch (e) { /* sin conexión: igual se cierra aquí */ }
        }
        window.MP_limpiarSesion();
        window.location.href = 'index.html';
    };

    /* ---------- Llamadas a funciones del servidor ---------- */
    function codigoDeError(error) {
        const msg = String((error && error.message) || '');
        if (error && error.code === 'PGRST202') return 'falta_sql';       // la función no existe: falta ejecutar el SQL
        if (/failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(msg)) return 'sin_conexion';
        if (/^[a-z_]+$/.test(msg)) return msg;                              // nuestros códigos: solo_admin, partido_inexistente...
        if (error && error.code === '42501') return 'sin_permiso';
        return 'error';
    }

    // Devuelve { ok: true, data } o { ok: false, error: 'codigo' } sin lanzar nunca
    window.MP_rpc = async function (nombre, args) {
        try {
            const { data, error } = await db.rpc(nombre, args || {});
            if (error) return { ok: false, error: codigoDeError(error), mensaje: error.message };
            if (data && typeof data === 'object' && data.error) return { ok: false, error: data.error };
            return { ok: true, data };
        } catch (e) {
            return { ok: false, error: 'sin_conexion', mensaje: String(e && e.message || e) };
        }
    };

    const TEXTOS_ERROR = {
        credenciales_invalidas: 'Usuario o contraseña incorrectos.',
        demasiados_intentos: 'Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.',
        sin_conexion: 'No hay conexión con el servidor. Revisa tu internet.',
        falta_sql: 'La base de datos no está al día con esta versión de la app. Avisa al administrador.',
        solo_admin: 'Esta acción es solo para el administrador. Activa el modo admin.',
        sin_sesion: 'Tu sesión ya no es válida. Vuelve a entrar.',
        sin_permiso: 'No tienes permiso para hacer eso (o el partido ya cerró).',
        password_corta: 'La contraseña debe tener al menos 6 caracteres.',
        usuario_existe: 'Ese nombre de usuario ya está en uso. Elige otro.',
        usuario_reservado: 'Ese nombre de usuario está reservado. Elige otro.',
        usuario_invalido: 'Nombre no válido: usa letras, números, espacios, punto, guion o guion bajo (máximo 30).',
        usuario_inexistente: 'Ese jugador no existe.',
        partido_inexistente: 'Ese partido ya no existe.',
        prediccion_invalida: 'La predicción no es válida para este partido.',
        resultado_invalido: 'El resultado no es válido.',
        empate_no_permitido: 'En este deporte no hay empates.',
        no_se_puede_eliminar_admin: 'No se puede eliminar la cuenta de administrador.',
    };
    window.MP_textoError = codigo => TEXTOS_ERROR[codigo] || 'Ocurrió un error. Inténtalo de nuevo.';

    // Comprueba la sesión en el servidor. Devuelve:
    //   false → la sesión ya no es válida (se cierra sola)
    //   { valida: true, ... } → todo bien (con desconocida: true si no se pudo comprobar por falta de red)
    // Nunca expulsa por un error de red.
    window.MP_verificarSesion = async function () {
        const usuario = leer(CLAVE);
        if (!usuario || !leer(CLAVE_TOKEN)) return false;
        const t0 = Date.now();
        const r = await window.MP_rpc('sesion_valida');
        const t1 = Date.now();
        if (!r.ok) return { valida: true, desconocida: true, usuario, es_admin: window.MP_esAdmin() };
        const info = r.data;
        if (!info.valida) { window.MP_cerrarSesion(false); return false; }
        guardar(CLAVE_ADMIN, info.es_admin ? '1' : '0');
        document.documentElement.classList.toggle('es-admin', !!info.es_admin);
        if (window.MP_Tiempo) window.MP_Tiempo.sincronizar(info.ahora, t0, t1);
        return info;
    };
})();
