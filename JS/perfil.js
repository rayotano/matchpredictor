/* ============================================================
   PERFIL — perfil.html
   Muestra la posición del usuario activo, sus estadísticas y sus
   predicciones, refrescando cada 15 segundos.
   ============================================================ */

const usuarioActivo = (() => { try { return localStorage.getItem('fw_usuario_activo') || ''; } catch (e) { return ''; } })();
if (!usuarioActivo || !MP_token()) window.location.href = 'index.html';
// Si el admin eliminó la cuenta, se cierra su sesión (y también al volver a la pestaña)
MP_verificarSesion();
document.addEventListener('visibilitychange', () => { if (!document.hidden) MP_verificarSesion(); });

const poner = (id, texto) => { document.getElementById(id).textContent = texto; };

// Las cuentas que no compiten (p. ej. la del admin) no tienen puesto en la tabla
const compite = MP_apareceEnTabla(usuarioActivo);

poner('nombre-perfil', usuarioActivo);
if (!compite) poner('subtitulo-perfil', 'Cuenta de administrador');
MP_Avatares.pintar(document.getElementById('avatar-perfil'), usuarioActivo);

/* ---------- Foto de perfil ---------- */
const entradaFoto = document.getElementById('foto-input');
const botonQuitarFoto = document.getElementById('quitar-foto');
const mensajeFoto = document.getElementById('foto-mensaje');
let temporizadorMensaje = null;

function avisarFoto(texto, esError) {
    clearTimeout(temporizadorMensaje);
    mensajeFoto.hidden = !texto;
    mensajeFoto.textContent = texto || '';
    mensajeFoto.classList.toggle('foto-mensaje--error', !!esError);
    if (texto && !esError) temporizadorMensaje = setTimeout(() => { mensajeFoto.hidden = true; }, 4000);
}

function ocupadoFoto(ocupado) {
    entradaFoto.disabled = ocupado;
    botonQuitarFoto.disabled = ocupado;
    document.getElementById('foto-perfil').classList.toggle('is-busy', ocupado);
    document.getElementById('cambiar-foto').classList.toggle('is-busy', ocupado);
}

// El botón "Quitar foto" solo aparece si ya hay una foto
function actualizarBotonQuitar() {
    botonQuitarFoto.hidden = !MP_Avatares.foto(usuarioActivo);
}
document.addEventListener('mp-avatares', actualizarBotonQuitar);
actualizarBotonQuitar();

entradaFoto.addEventListener('change', async () => {
    const archivo = entradaFoto.files[0];
    entradaFoto.value = '';
    if (!archivo) return;
    ocupadoFoto(true);
    avisarFoto('Guardando tu foto...');
    try {
        await MP_Avatares.subir(usuarioActivo, archivo);
        avisarFoto('Foto actualizada.');
    } catch (err) {
        console.error('Error guardando la foto:', err);
        avisarFoto(MP_Avatares.mensajeDeError(err), true);
    } finally {
        ocupadoFoto(false);
    }
});

botonQuitarFoto.addEventListener('click', async () => {
    const seguro = await MP_Dialogos.confirmar({ titulo: 'Quitar tu foto de perfil', mensaje: 'Volverá a mostrarse tu inicial.', aceptar: 'Quitar foto', peligro: true });
    if (!seguro) return;
    ocupadoFoto(true);
    avisarFoto('Quitando tu foto...');
    try {
        await MP_Avatares.quitar(usuarioActivo);
        avisarFoto('Foto quitada.');
    } catch (err) {
        console.error('Error quitando la foto:', err);
        avisarFoto(MP_Avatares.mensajeDeError(err), true);
    } finally {
        ocupadoFoto(false);
    }
});

let miPuesto = { puntos: 0, posicion: 0, total: 0 };
let esLider = false;
let datosLogros = { predicciones: 0, mas3: 0, aciertos: 0, mejorRacha: 0, rachaActual: 0, efectividad: null };

async function cargarPerfil() {
    try {
        const { data, error } = await db
            .from('tabla')
            .select('usuario, puntos')
            .order('puntos', { ascending: false })
            .order('usuario', { ascending: true });

        if (error) throw error;

        const todos = data || [];
        const miData = todos.find(u => u.usuario === usuarioActivo);

        // El puesto se cuenta solo entre quienes compiten (la cuenta del admin no entra)
        const tabla = todos.filter(u => MP_apareceEnTabla(u.usuario));
        // Con los mismos puntos se comparte puesto (igual que en la tabla de posiciones)
        const yo = tabla.find(u => u.usuario === usuarioActivo);
        const miPosicion = compite && yo ? 1 + tabla.filter(u => u.puntos > yo.puntos).length : 0;

        miPuesto = { puntos: miData ? miData.puntos : 0, posicion: miPosicion, total: tabla.length };
        esLider = compite && miPosicion === 1 && tabla.length >= 2 && tabla.filter(u => u.puntos === yo.puntos).length === 1;
        pintarInsignias();
        poner('puntos-display', miData ? miData.puntos : 0);
        poner('posicion-display', miPosicion > 0 ? '#' + miPosicion : '—');
        poner('total-display', miPosicion > 0 ? 'de ' + tabla.length : (compite ? 'en la tabla' : 'fuera de la tabla'));

    } catch (err) {
        console.error('Error cargando perfil:', err);
        poner('puntos-display', 'Error');
        poner('posicion-display', 'Error');
    }
}

async function cargarEstadisticas() {
    try {
        const [preds, estados, fechas] = await Promise.all([
            db.from('predicciones').select('card_id, local, visitante, marcador, gl, gv, puntos').eq('usuario', usuarioActivo),
            db.from('partidos_estado').select('*'),
            db.from('partidos').select('card_id, inicia_en, orden, created_at')
        ]);
        if (preds.error) throw preds.error;

        const lista = preds.data || [];
        const resultados = {};
        (estados.data || []).forEach(e => { resultados[e.card_id] = e; });

        // Las igualdades en partidos de jugadores (0 puntos) no cuentan como acierto ni como fallo
        const calificadas = lista.filter(p => p.puntos != null && p.puntos !== 0);
        const cuenta = valor => calificadas.filter(p => p.puntos === valor).length;
        const totales = { mas3: cuenta(3), mas1: cuenta(1), menos1: cuenta(-1) };

        poner('predicciones-display', lista.length);
        poner('efectividad-display', calificadas.length
            ? Math.round(100 * (totales.mas3 + totales.mas1) / calificadas.length) + '%'
            : '—');

        Object.entries(totales).forEach(([clave, n]) => {
            poner('n-' + clave, n);
            document.querySelector('#barra-rendimiento .barra-' + clave).style.flexGrow = n;
        });

        // Rachas: se ordenan por la fecha del partido (o por su orden si no tiene hora)
        const info = {};
        (fechas.data || []).forEach(f => { info[f.card_id] = f; });
        const clave = p => { const f = info[p.card_id] || {}; return f.inicia_en ? Date.parse(f.inicia_en) : (Number(f.orden) || 0); };
        const rachas = calcularRachas(lista.map(p => ({ puntos: p.puntos, clave: clave(p) })));
        datosLogros = { predicciones: lista.length, mas3: totales.mas3, aciertos: totales.mas3 + totales.mas1,
            mejorRacha: rachas.mejor, rachaActual: rachas.actual,
            efectividad: calificadas.length ? Math.round(100 * (totales.mas3 + totales.mas1) / calificadas.length) : null };
        poner('racha-actual', rachas.actual);
        poner('racha-mejor', rachas.mejor);
        pintarInsignias();

        renderHistorial(lista, resultados);
    } catch (err) {
        console.error('Error cargando estadísticas:', err);
        renderMensaje('No se pudieron cargar tus predicciones. Revisa la conexión.');
    }
}

function renderMensaje(texto) {
    const li = document.createElement('li');
    li.className = 'historial-vacio';
    li.textContent = texto;
    document.getElementById('historial').replaceChildren(li);
}

// Pendientes primero; los textos se escriben con textContent
function renderHistorial(lista, resultados) {
    if (!lista.length) {
        renderMensaje('Aún no tienes predicciones. Ve a Partidos y haz la primera.');
        return;
    }
    const crear = (etiqueta, clase, texto) => {
        const el = document.createElement(etiqueta);
        el.className = clase;
        if (texto != null) el.textContent = texto;
        return el;
    };
    const ordenada = [...lista].sort((a, b) => Number(a.puntos != null) - Number(b.puntos != null));

    document.getElementById('historial').replaceChildren(...ordenada.map(p => {
        const texto = describirPrediccion(p.marcador || (p.gl + ' - ' + p.gv), p.local, p.visitante);
        const final = resultados[p.card_id];
        let detalle = 'Tu predicción: ' + texto.principal;
        if (texto.detalle) detalle += ', ' + texto.detalle.replace('Gana', 'gana');
        if (p.puntos != null && final?.resultado_local != null) {
            detalle += '. Final: ' + final.resultado_local + ' - ' + final.resultado_visitante;
        }

        const li = crear('li', 'historial-item');
        const info = crear('div', 'historial-info');
        info.append(crear('strong', '', p.local + ' vs ' + p.visitante), crear('span', '', detalle));

        let clase = 'badge-pendiente', marca = 'Pendiente';
        if (p.puntos != null) {
            clase = p.puntos === 3 ? 'badge-mas3' : p.puntos === 1 ? 'badge-mas1' : p.puntos === 0 ? 'badge-cero' : 'badge-menos1';
            marca = p.puntos > 0 ? '+' + p.puntos : p.puntos === 0 ? '0' : '−1';
        }
        li.append(info, crear('span', 'badge-puntos ' + clase, marca));
        return li;
    }));
}

function pintarInsignias() {
    const cont = document.getElementById('insignias');
    if (!cont) return;
    cont.textContent = '';
    calcularInsignias({ ...datosLogros, esLider }).forEach(i => {
        const li = document.createElement('li');
        li.className = 'insignia' + (i.obtenida ? ' insignia--ganada' : '');
        li.dataset.insignia = i.clave;
        li.title = i.descripcion;
        const icono = document.createElement('span');
        icono.className = 'insignia__icono';
        icono.innerHTML = ICONOS_INSIGNIA[i.clave];     // SVG propio de la app, no viene de la base de datos
        const texto = document.createElement('span');
        texto.className = 'insignia__texto';
        texto.textContent = i.titulo;
        li.append(icono, texto);
        cont.appendChild(li);
    });
}

/* ---------- Cambiar mi contraseña ---------- */
const formClave = document.getElementById('form-clave');
function avisarClave(texto, esError) {
    const p = document.getElementById('clave-mensaje');
    p.hidden = !texto;
    p.textContent = texto || '';
    p.classList.toggle('foto-mensaje--error', !!esError);
}
document.getElementById('btn-abrir-clave').addEventListener('click', () => {
    formClave.hidden = !formClave.hidden;
    avisarClave('');
});
formClave.addEventListener('submit', async e => {
    e.preventDefault();
    const actual = document.getElementById('clave-actual').value;
    const nueva = document.getElementById('clave-nueva').value;
    const repetir = document.getElementById('clave-repetir').value;
    if (nueva !== repetir) { avisarClave('Las contraseñas nuevas no coinciden.', true); return; }
    const btn = document.getElementById('btn-guardar-clave');
    btn.disabled = true;
    const r = await MP_rpc('cambiar_password', { p_actual: actual, p_nueva: nueva });
    btn.disabled = false;
    if (!r.ok) { avisarClave(MP_textoError(r.error), true); return; }
    formClave.reset();
    formClave.hidden = true;
    avisarClave('Contraseña cambiada. Tus otros dispositivos tendrán que entrar de nuevo.');
});

/* ---------- Compartir mi puesto (imagen) ---------- */
function dibujarTarjetaPuesto() {
    const W = 1080, H = 1080;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    const fondo = x.createLinearGradient(0, 0, W, H);
    fondo.addColorStop(0, '#0b1220'); fondo.addColorStop(1, '#1e3a8a');
    x.fillStyle = fondo; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,0.06)';
    x.beginPath(); x.arc(W - 120, 140, 260, 0, Math.PI * 2); x.fill();

    x.fillStyle = '#93c5fd'; x.font = '700 44px "Segoe UI", Arial, sans-serif'; x.textAlign = 'center';
    x.fillText('MATCH PREDICTOR', W / 2, 120);
    x.fillStyle = '#f8fafc'; x.font = '700 72px "Segoe UI", Arial, sans-serif';
    x.fillText(usuarioActivo, W / 2, 260);

    x.fillStyle = '#f59e0b'; x.font = '800 300px "Segoe UI", Arial, sans-serif';
    x.fillText(miPuesto.posicion > 0 ? '#' + miPuesto.posicion : '—', W / 2, 580);
    x.fillStyle = '#94a3b8'; x.font = '500 44px "Segoe UI", Arial, sans-serif';
    x.fillText(miPuesto.posicion > 0 ? 'de ' + miPuesto.total + ' jugadores' : 'sin puesto', W / 2, 650);

    const cifras = [[String(miPuesto.puntos), 'puntos'], [datosLogros.efectividad != null ? datosLogros.efectividad + '%' : '—', 'efectividad'], [String(datosLogros.mejorRacha), 'mejor racha']];
    cifras.forEach(([valor, texto], i) => {
        const cx = 180 + i * 360;
        x.fillStyle = 'rgba(255,255,255,0.08)';
        x.beginPath(); x.roundRect(cx - 150, 740, 300, 220, 28); x.fill();
        x.fillStyle = '#f8fafc'; x.font = '800 90px "Segoe UI", Arial, sans-serif'; x.fillText(valor, cx, 850);
        x.fillStyle = '#94a3b8'; x.font = '500 36px "Segoe UI", Arial, sans-serif'; x.fillText(texto, cx, 915);
    });
    return c;
}

async function compartirPuesto() {
    const btn = document.getElementById('btn-compartir');
    btn.disabled = true;
    try {
        const lienzo = dibujarTarjetaPuesto();
        const blob = await new Promise(r => lienzo.toBlob(r, 'image/png'));
        const texto = 'Voy ' + (miPuesto.posicion > 0 ? '#' + miPuesto.posicion : 'en la tabla') + ' con ' + miPuesto.puntos + ' puntos en Match Predictor.';
        const archivo = new File([blob], 'mi-puesto.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
            await navigator.share({ files: [archivo], text: texto });
        } else {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = 'mi-puesto.png';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
            window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener');
        }
    } catch (err) {
        if (err && err.name !== 'AbortError') console.error('No se pudo compartir:', err);
    } finally {
        btn.disabled = false;
    }
}
document.getElementById('btn-compartir').addEventListener('click', compartirPuesto);

function refrescar() {
    cargarPerfil();
    cargarEstadisticas();
    MP_Avatares.sincronizar();   // por si cambiaste la foto desde otro dispositivo
}

refrescar();
setInterval(refrescar, 15000);

function cerrarSesion() {
    MP_cerrarSesion();
}
