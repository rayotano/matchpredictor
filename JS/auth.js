/* ============================================================
   LOGIN Y CREAR CUENTA — index.html
   Las contraseñas ya NO están en el navegador: el servidor (Supabase)
   las guarda cifradas y entrega un token de sesión (ver sesion.js).
   - iniciar_sesion   → entra con usuario y contraseña
   - registrar_cuenta → cualquier persona crea su cuenta (y entra)
   El usuario "rayc" es el administrador y puede eliminar jugadores
   desde la Tabla.
   ============================================================ */

const $ = id => document.getElementById(id);
let modo = 'entrar';

function mostrarModo(nuevo) {
    modo = nuevo;
    const entrar = nuevo === 'entrar';
    $('panel-entrar').hidden = !entrar;
    $('panel-crear').hidden = entrar;
    [['tab-entrar', entrar], ['tab-crear', !entrar]].forEach(([id, activo]) => {
        $(id).classList.toggle('active', activo);
        $(id).setAttribute('aria-selected', String(activo));
    });
    $('error-msg').classList.remove('show');
    $('error-crear').classList.remove('show');
    setTimeout(() => $(entrar ? 'username' : 'nuevo-usuario').focus(), 50);
}

function mostrarError(el, texto) {
    el.textContent = texto;
    el.classList.add('show');
}

async function entrarConSesion(r) {
    MP_guardarSesion(r.data.usuario, r.data.token, !!r.data.es_admin);   // queda guardada hasta cerrar sesión o ser eliminado
    window.location.href = 'partidos.html';
}

window.iniciarSesion = async function () {
    const user = $('username').value.trim();
    const pass = $('password').value;
    const errorMsg = $('error-msg');
    const btn = $('btn-login');

    errorMsg.classList.remove('show');

    if (!user || !pass) { mostrarError(errorMsg, 'Escribe tu usuario y tu contraseña.'); return; }

    btn.textContent = 'Entrando...';
    btn.disabled = true;

    const r = await MP_rpc('iniciar_sesion', { p_usuario: user, p_password: pass });
    if (r.ok && r.data && r.data.token) { entrarConSesion(r); return; }

    if (!r.ok && r.error === 'error') console.error('Error de inicio de sesión:', r.mensaje);
    mostrarError(errorMsg, MP_textoError(r.error));
    btn.textContent = 'Iniciar Sesión';
    btn.disabled = false;
};

window.crearCuenta = async function () {
    const user = $('nuevo-usuario').value.trim();
    const pass = $('nueva-password').value;
    const repite = $('repite-password').value;
    const errorEl = $('error-crear');
    const btn = $('btn-crear');

    errorEl.classList.remove('show');

    if (!user || !pass) { mostrarError(errorEl, 'Escribe un nombre de usuario y crea una contraseña.'); return; }
    if (pass.length < 6) { mostrarError(errorEl, MP_textoError('password_corta')); return; }
    if (pass !== repite) { mostrarError(errorEl, 'Las contraseñas no coinciden.'); return; }

    btn.textContent = 'Creando cuenta...';
    btn.disabled = true;

    const reg = await MP_rpc('registrar_cuenta', { p_usuario: user, p_password: pass });
    if (!reg.ok) {
        if (reg.error === 'error') console.error('Error al crear la cuenta:', reg.mensaje);
        mostrarError(errorEl, MP_textoError(reg.error));
        btn.textContent = 'Crear cuenta y entrar';
        btn.disabled = false;
        return;
    }

    // Cuenta creada: se entra directamente (así también aparece en la tabla)
    const r = await MP_rpc('iniciar_sesion', { p_usuario: user, p_password: pass });
    if (r.ok && r.data && r.data.token) { entrarConSesion(r); return; }

    // La cuenta existe pero no se pudo entrar: se vuelve al inicio de sesión con el usuario escrito
    mostrarModo('entrar');
    $('username').value = user;
    mostrarError($('error-msg'), 'Cuenta creada. Inicia sesión con tu contraseña.');
    btn.textContent = 'Crear cuenta y entrar';
    btn.disabled = false;
};

$('tab-entrar').addEventListener('click', () => mostrarModo('entrar'));
$('tab-crear').addEventListener('click', () => mostrarModo('crear'));
$('btn-login').addEventListener('click', () => window.iniciarSesion());
$('btn-crear').addEventListener('click', () => window.crearCuenta());

document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.classList.contains('ver-pass')) return;
    if (modo === 'entrar') window.iniciarSesion(); else window.crearCuenta();
});

// Mostrar u ocultar la contraseña (cada botón controla su propio campo)
document.querySelectorAll('.ver-pass').forEach(boton => {
    boton.addEventListener('click', () => {
        const campo = $(boton.dataset.campo);
        const mostrar = campo.type === 'password';
        campo.type = mostrar ? 'text' : 'password';
        boton.textContent = mostrar ? 'Ocultar' : 'Ver';
        boton.setAttribute('aria-pressed', String(mostrar));
    });
});

// Si ya inició sesión antes, entra directo (salvo que el administrador lo haya eliminado)
(async function () {
    if (!MP_token()) { document.body.classList.remove('comprobando'); return; }
    const sesion = await MP_verificarSesion();
    if (sesion) { window.location.replace('partidos.html'); return; }
    document.body.classList.remove('comprobando');   // MP_verificarSesion ya cerró la sesión si no valía
})();
