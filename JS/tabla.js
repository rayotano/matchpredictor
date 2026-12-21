/* ============================================================
   TABLA DE POSICIONES — tabla.html
   Ranking general o de la semana, filtrable por liga. El administrador
   (modo admin activo, comprobado en el servidor) puede editar puntos,
   agregar jugadores, cambiarles la clave, eliminarlos y gestionar ligas.
   ============================================================ */

const leerLocal = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const usuarioActivo = leerLocal('fw_usuario_activo');
if (!usuarioActivo || !MP_token()) window.location.href = 'index.html';

let modoAdmin = false;
let tablaActual = [];
let periodo = leerLocal('fw_periodo_tabla') === 'semana' ? 'semana' : 'general';
let ligas = [];                 // [{ id, nombre, miembros: [usuario] }]
let ligaActiva = leerLocal('fw_liga_activa');   // id de liga o '' = todos

const aviso = document.getElementById('aviso-fuera');

(async function iniciar() {
    const sesion = await MP_verificarSesion();   // si el admin eliminó esta cuenta, se cierra la sesión
    if (!sesion) return;
    if (sesion.admin_activo) activarAdminTabla();
    await cargarLigas();
    renderControlesTabla();
    cargarTabla();
    setInterval(() => { if (!document.hidden) cargarTabla(); }, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { MP_verificarSesion(); cargarTabla(); } });
})();

async function cargarLigas() {
    try {
        const [l, m] = await Promise.all([
            db.from('ligas').select('id, nombre').order('nombre'),
            db.from('liga_miembros').select('liga_id, usuario')
        ]);
        if (l.error) throw l.error;
        if (m.error) throw m.error;
        ligas = (l.data || []).map(x => ({ id: String(x.id), nombre: x.nombre,
            miembros: (m.data || []).filter(y => String(y.liga_id) === String(x.id)).map(y => y.usuario) }));
        if (ligaActiva && !ligas.some(x => x.id === ligaActiva)) ligaActiva = '';
    } catch (err) {
        console.error('Error cargando ligas (¿falta el SQL nuevo?):', err);
        ligas = [];
    }
}

// Pestañas General / Esta semana y botones de ligas
function renderControlesTabla() {
    const per = document.getElementById('periodo-tabs');
    per.textContent = '';
    [['general', 'General'], ['semana', 'Esta semana']].forEach(([clave, texto]) => {
        const b = crear('button', 'vista-tab' + (periodo === clave ? ' active' : ''), texto);
        b.type = 'button';
        b.id = 'periodo-' + clave;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(periodo === clave));
        b.addEventListener('click', () => {
            periodo = clave;
            try { localStorage.setItem('fw_periodo_tabla', clave); } catch (e) { /* ignorar */ }
            renderControlesTabla();
            cargarTabla();
        });
        per.appendChild(b);
    });

    const cont = document.getElementById('liga-chips');
    cont.textContent = '';
    cont.hidden = ligas.length === 0;
    [{ id: '', nombre: 'Todos' }, ...ligas].forEach(l => {
        const b = crear('button', 'chip' + (ligaActiva === l.id ? ' active' : ''), l.nombre);
        b.type = 'button';
        b.dataset.liga = l.id;
        b.addEventListener('click', () => {
            ligaActiva = l.id;
            try { localStorage.setItem('fw_liga_activa', l.id); } catch (e) { /* ignorar */ }
            renderControlesTabla();
            renderTabla(filtrarPorLiga(tablaBase));
        });
        cont.appendChild(b);
    });
}

let tablaBase = [];   // ranking completo del periodo, antes de filtrar por liga

function filtrarPorLiga(lista) {
    const liga = ligas.find(l => l.id === ligaActiva);
    return liga ? lista.filter(u => liga.miembros.includes(u.usuario)) : lista;
}

async function cargarTabla() {
    try {
        let todos;
        if (periodo === 'semana') {
            const { desde, hasta } = MP_Tiempo.semana(MP_Tiempo.ahora());
            const { data, error } = await db.rpc('ranking_periodo', { p_desde: new Date(desde).toISOString(), p_hasta: new Date(hasta).toISOString() });
            if (error) throw error;
            todos = data || [];
        } else {
            const { data, error } = await db.from('tabla').select('usuario, puntos')
                .order('puntos', { ascending: false }).order('usuario', { ascending: true });
            if (error) throw error;
            todos = data || [];
        }

        // Las cuentas que no compiten (p. ej. "rayc", la del admin) no salen en la clasificación
        tablaBase = todos.filter(u => MP_apareceEnTabla(u.usuario));
        tablaActual = filtrarPorLiga(tablaBase);
        renderTabla(tablaActual);
        aviso.hidden = MP_apareceEnTabla(usuarioActivo);
        if (window.MP_Avatares) window.MP_Avatares.sincronizar();

        const sync = document.getElementById('sync-status');
        sync.classList.remove('sync-indicator--offline');
        sync.innerHTML = '<span class="sync-dot"></span> En vivo';
    } catch (err) {
        console.error('Error cargando tabla:', err);
        const sync = document.getElementById('sync-status');
        sync.classList.add('sync-indicator--offline');
        sync.innerHTML = '<span class="sync-dot sync-dot--offline"></span> Sin conexión';
    }
}

// Los nombres se escriben siempre como texto, nunca como HTML
function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto != null) el.textContent = texto;
    return el;
}

// Avatar redondo: la foto de perfil si el jugador la tiene, si no su inicial
function crearAvatar(nombre) {
    const avatar = crear('span', 'avatar', (String(nombre).trim().charAt(0) || '?').toUpperCase());
    if (window.MP_Avatares) window.MP_Avatares.pintar(avatar, nombre);
    return avatar;
}

// Puesto de cada jugador: quienes tienen los mismos puntos comparten puesto (1, 1, 3...)
function calcularPuestos(tabla) {
    return tabla.map((u, i) => {
        let j = i;
        while (j > 0 && tabla[j - 1].puntos === u.puntos) j--;
        return j + 1;
    });
}

// Los tres primeros; se oculta mientras nadie vaya por delante
function renderPodio(tabla, puestos) {
    const podio = document.getElementById('podio');
    podio.textContent = '';
    const hayVentaja = tabla.length >= 3 && tabla[0].puntos !== tabla[tabla.length - 1].puntos;
    podio.hidden = !hayVentaja;
    if (!hayVentaja) return;

    tabla.slice(0, 3).forEach((jugador, i) => {
        const puesto = crear('li', 'podio-puesto podio-puesto--' + (i + 1));
        const lugar = puestos[i];
        puesto.style.setProperty('--metal', lugar === 1 ? 'var(--gold)' : lugar === 2 ? 'var(--plata)' : 'var(--bronce)');
        const nombre = crear('span', 'podio-nombre', jugador.usuario);
        nombre.title = jugador.usuario;
        const base = crear('div', 'podio-base');
        base.append(crear('strong', null, lugar), crear('span', null, jugador.puntos + ' pts'));
        puesto.append(crearAvatar(jugador.usuario), nombre, base);
        podio.appendChild(puesto);
    });
}

function renderTabla(tabla) {
    tabla = [...tabla].sort((a, b) => (b.puntos - a.puntos) || String(a.usuario).localeCompare(String(b.usuario), 'es', { sensitivity: 'base' }));
    const puestos = calcularPuestos(tabla);
    const tbody = document.getElementById('tabla-body');
    tbody.textContent = '';

    document.getElementById('col-acciones').style.display = modoAdmin ? '' : 'none';
    document.getElementById('total-jugadores').textContent =
        tabla.length === 1 ? '1 jugador' : tabla.length + ' jugadores';
    renderPodio(tabla, puestos);

    if (tabla.length === 0) {
        const celda = crear('td', 'table-empty-state', 'No hay jugadores aún.');
        celda.colSpan = modoAdmin ? 5 : 4;
        const fila = crear('tr');
        fila.appendChild(celda);
        tbody.appendChild(fila);
        return;
    }

    const lider = tabla[0].puntos;
    tabla.forEach((jugador, index) => {
        const esActivo = jugador.usuario === usuarioActivo;
        const tr = crear('tr', esActivo ? 'row--active' : '');

        const puesto = crear('td', 'col-pos');
        puesto.appendChild(crear('span', 'rank rank--' + puestos[index], puestos[index]));

        const celdaNombre = crear('td');
        const persona = crear('div', 'persona');
        persona.append(crearAvatar(jugador.usuario), crear('span', 'persona-nombre', jugador.usuario));
        if (esActivo) persona.appendChild(crear('span', 'player-name-tag', 'Tú'));
        celdaNombre.appendChild(persona);

        const puntos = crear('td', 'col-num');
        puntos.appendChild(crear('span', 'points', jugador.puntos));

        const dif = jugador.puntos - lider;
        tr.append(puesto, celdaNombre, puntos, crear('td', 'col-num col-dif', dif === 0 ? '—' : '−' + Math.abs(dif)));

        if (modoAdmin) {
            const acciones = crear('td', 'col-acciones');
            const editar = crear('button', 'btn-edit', 'Editar');
            editar.addEventListener('click', () => editarPuntos(jugador.usuario));
            const clave = crear('button', 'btn-edit', 'Clave');
            clave.addEventListener('click', () => cambiarClaveJugador(jugador.usuario));
            const eliminar = crear('button', 'btn-delete', 'Eliminar');
            eliminar.addEventListener('click', () => eliminarJugador(jugador.usuario));
            acciones.append(editar, clave, eliminar);
            tr.appendChild(acciones);
        }
        tbody.appendChild(tr);
    });
}

// Editar puntos (solo ranking general)
async function editarPuntos(usuario) {
    if (periodo !== 'general') { MP_Dialogos.avisar('Para editar puntos cambia a la tabla General.', true); return; }
    const jugador = tablaBase.find(u => u.usuario === usuario);
    if (!jugador) return;

    const r = await MP_Dialogos.formulario({
        titulo: 'Editar puntos',
        mensaje: 'Puntos de ' + usuario,
        aceptar: 'Guardar',
        campos: [{ id: 'puntos', etiqueta: 'Puntos', tipo: 'number', valor: jugador.puntos, autocomplete: 'off' }],
        validar: v => /^-?\d+$/.test(String(v.puntos).trim()) ? '' : 'Escribe un número entero.'
    });
    if (!r) return;
    const num = parseInt(r.puntos, 10);

    const { error } = await db.from('tabla').update({ puntos: num }).eq('usuario', usuario);
    if (error) { errorAdminTabla(error, 'Error al guardar. Verifica tu conexión.'); return; }
    cargarTabla();
}

// Cuentas creadas que todavía no han entrado (no salen en la tabla); solo las ve el admin
async function cargarPendientes() {
    const caja = document.getElementById('pendientes');
    if (!modoAdmin) { caja.hidden = true; return; }
    const r = await MP_rpc('admin_jugadores_pendientes');
    const lista = document.getElementById('pendientes-lista');
    lista.textContent = '';
    const nombres = r.ok && Array.isArray(r.data) ? r.data : [];
    caja.hidden = nombres.length === 0;
    nombres.forEach(usuario => {
        const fila = crear('div', 'pendientes__fila');
        fila.appendChild(crear('span', 'pendientes__nombre', usuario));
        const clave = crear('button', 'btn-admin-mini', 'Clave');
        clave.type = 'button';
        clave.addEventListener('click', () => cambiarClaveJugador(usuario));
        const quitar = crear('button', 'btn-admin-mini btn-reset', 'Eliminar');
        quitar.type = 'button';
        quitar.addEventListener('click', () => eliminarJugador(usuario));
        fila.append(clave, quitar);
        lista.appendChild(fila);
    });
}

async function eliminarJugador(usuario) {
    const seguro = await MP_Dialogos.confirmar({
        titulo: 'Eliminar a ' + usuario,
        mensaje: 'Se borran su cuenta, sus puntos y sus predicciones.\n\nNo podrá volver a entrar. Esto no se puede deshacer.',
        aceptar: 'Eliminar jugador',
        peligro: true
    });
    if (!seguro) return;
    const r = await MP_rpc('admin_eliminar_jugador', { p_usuario: usuario });
    if (!r.ok) { errorAdminTabla({ error: r.error }, 'Error al eliminar.'); return; }
    await cargarLigas();
    renderControlesTabla();
    cargarTabla();
    cargarPendientes();
}

async function agregarJugador() {
    const datos = await MP_Dialogos.formulario({
        titulo: 'Agregar jugador',
        mensaje: 'Crea la cuenta y pásale el usuario y la contraseña. Aparecerá en la tabla cuando inicie sesión por primera vez.',
        aceptar: 'Crear cuenta',
        campos: [
            { id: 'usuario', etiqueta: 'Nombre de usuario', maxlength: 30, autocomplete: 'off' },
            { id: 'clave', etiqueta: 'Contraseña inicial', tipo: 'text', autocomplete: 'off', placeholder: 'Mínimo 6 caracteres' }
        ],
        validar: v => !v.usuario.trim() ? 'Escribe el nombre de usuario.'
            : v.clave.length < 6 ? MP_textoError('password_corta') : ''
    });
    if (!datos) return;
    const r = await MP_rpc('admin_crear_cuenta', { p_usuario: datos.usuario, p_password: datos.clave });
    if (!r.ok) { errorAdminTabla({ error: r.error }, 'No se pudo crear el jugador.'); return; }
    await MP_Dialogos.informar('Cuenta creada', 'Usuario: ' + datos.usuario.trim() + '\nContraseña: ' + datos.clave + '\n\nPásale estos datos. Aparecerá en la tabla cuando inicie sesión por primera vez.');
    cargarTabla();
    cargarPendientes();
}

async function cambiarClaveJugador(usuario) {
    const datos = await MP_Dialogos.formulario({
        titulo: 'Cambiar contraseña',
        mensaje: 'Nueva contraseña para ' + usuario + '. Se le cerrará la sesión en todos sus dispositivos.',
        aceptar: 'Cambiar contraseña',
        campos: [{ id: 'clave', etiqueta: 'Contraseña nueva', tipo: 'text', autocomplete: 'off', placeholder: 'Mínimo 6 caracteres' }],
        validar: v => v.clave.length < 6 ? MP_textoError('password_corta') : ''
    });
    if (!datos) return;
    const r = await MP_rpc('admin_cambiar_password', { p_usuario: usuario, p_nueva: datos.clave });
    if (!r.ok) { errorAdminTabla({ error: r.error }, 'No se pudo cambiar la contraseña.'); return; }
    MP_Dialogos.avisar('Contraseña cambiada');
}

function errorAdminTabla(err, porDefecto) {
    if (err.code === '42501' || err.error === 'solo_admin') {
        bloquearAdmin();
        MP_Dialogos.avisar('El modo admin caducó (dura 2 horas). Actívalo de nuevo.', true);
        return;
    }
    console.error(err);
    MP_Dialogos.avisar(err.error ? MP_textoError(err.error) : porDefecto, true);
}

/* ---------- Ligas (admin) ---------- */
function abrirLigas() {
    renderLigasAdmin();
    document.getElementById('modal-ligas').classList.add('show');
}
function cerrarLigas() {
    document.getElementById('modal-ligas').classList.remove('show');
}

function renderLigasAdmin() {
    const cont = document.getElementById('ligas-lista');
    cont.textContent = '';
    if (!ligas.length) cont.appendChild(crear('p', 'modal-subtitle', 'Todavía no hay ligas. Crea la primera.'));
    const jugadores = tablaBase.map(u => u.usuario);
    ligas.forEach(liga => {
        const caja = crear('div', 'liga-admin');
        const cab = crear('div', 'liga-admin__cab');
        cab.appendChild(crear('strong', null, liga.nombre));
        const borrar = crear('button', 'btn-delete', 'Borrar liga');
        borrar.addEventListener('click', async () => {
            const seguro = await MP_Dialogos.confirmar({
                titulo: 'Borrar la liga ' + liga.nombre,
                mensaje: 'Los jugadores no se borran, solo el grupo.',
                aceptar: 'Borrar liga',
                peligro: true
            });
            if (!seguro) return;
            const { error } = await db.from('ligas').delete().eq('id', liga.id);
            if (error) { errorAdminTabla(error, 'No se pudo borrar la liga.'); return; }
            await cargarLigas(); renderControlesTabla(); renderLigasAdmin(); renderTabla(filtrarPorLiga(tablaBase));
        });
        cab.appendChild(borrar);
        caja.appendChild(cab);
        jugadores.forEach(j => {
            const etiqueta = crear('label', 'liga-admin__jugador');
            const marca = document.createElement('input');
            marca.type = 'checkbox';
            marca.checked = liga.miembros.includes(j);
            marca.addEventListener('change', async () => {
                const q = marca.checked
                    ? db.from('liga_miembros').insert({ liga_id: liga.id, usuario: j })
                    : db.from('liga_miembros').delete().eq('liga_id', liga.id).eq('usuario', j);
                const { error } = await q;
                if (error) { marca.checked = !marca.checked; errorAdminTabla(error, 'No se pudo guardar.'); return; }
                liga.miembros = marca.checked ? [...liga.miembros, j] : liga.miembros.filter(x => x !== j);
                renderTabla(filtrarPorLiga(tablaBase));
            });
            etiqueta.append(marca, crear('span', null, j));
            caja.appendChild(etiqueta);
        });
        cont.appendChild(caja);
    });
}

async function crearLiga() {
    const datos = await MP_Dialogos.formulario({
        titulo: 'Nueva liga',
        mensaje: 'Un grupo privado de jugadores con su propia clasificación.',
        aceptar: 'Crear liga',
        campos: [{ id: 'nombre', etiqueta: 'Nombre de la liga', maxlength: 40, autocomplete: 'off' }],
        validar: v => v.nombre.trim() ? '' : 'Escribe un nombre para la liga.'
    });
    if (!datos) return;
    const { error } = await db.from('ligas').insert({ nombre: datos.nombre.trim() });
    if (error) { errorAdminTabla(error, /duplicate|unique/i.test(error.message || '') ? 'Ya existe una liga con ese nombre.' : 'No se pudo crear la liga.'); return; }
    await cargarLigas(); renderControlesTabla(); renderLigasAdmin();
}

/* ---------- Modo admin ---------- */
function pedirAdmin() {
    if (!MP_esAdmin()) return;   // solo la sesión del administrador (rayc)
    document.getElementById('admin-pass').value = '';
    document.getElementById('admin-error').classList.remove('show');
    document.getElementById('admin-modal').classList.add('show');
    setTimeout(() => document.getElementById('admin-pass').focus(), 100);
}

function cerrarModal() {
    document.getElementById('admin-modal').classList.remove('show');
}

function activarAdminTabla() {
    modoAdmin = true;
    document.getElementById('admin-bar').classList.add('show');
    document.getElementById('admin-btn').style.display = 'none';
    cargarPendientes();
}

async function verificarAdmin() {
    if (!MP_esAdmin()) return;
    const error = document.getElementById('admin-error');
    error.classList.remove('show');
    const r = await MP_rpc('admin_activar', { p_password: document.getElementById('admin-pass').value });
    if (r.ok) {
        cerrarModal();
        activarAdminTabla();
        renderTabla(tablaActual);
    } else {
        error.textContent = r.error === 'credenciales_invalidas' ? 'Contraseña incorrecta.' : MP_textoError(r.error);
        error.classList.add('show');
    }
}

function bloquearAdmin() {
    modoAdmin = false;
    document.getElementById('admin-bar').classList.remove('show');
    document.getElementById('admin-btn').style.display = '';
    document.getElementById('pendientes').hidden = true;
    renderTabla(tablaActual);
}

async function salirAdminTabla() {
    await MP_rpc('admin_salir');
    bloquearAdmin();
}

function cerrarSesion() {
    MP_cerrarSesion();
}
