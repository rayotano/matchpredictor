/* ============================================================
   PARTIDOS — modo administrador (partidos.html)
   ------------------------------------------------------------
   Se carga después de partidos.js y usa sus variables globales.
   Solo la cuenta de administrador (rayc) ve el botón "Partidos";
   la contraseña de admin se comprueba en el servidor (admin_activar)
   y el permiso dura 2 horas. Aunque alguien tocara este archivo en su
   navegador, Supabase rechaza cualquier escritura sin el modo admin activo.

   Índice:
     1. Entrar y salir del modo admin
     2. Controles por partido (bloquear, resultado, editar, quitar)
     3. Crear y editar partidos (nombres, fecha y hora, imágenes)
     4. Quitar un partido y resetear las predicciones
     5. Resultado y reparto de puntos (en el servidor)
     6. Imágenes de equipos
   ============================================================ */

/* ------------------------------------------------------------
   1. ENTRAR Y SALIR DEL MODO ADMIN
   ------------------------------------------------------------ */
function pedirAdminPartidos() {
    if (!MP_esAdmin()) return;   // solo la sesión del administrador (rayc)
    document.getElementById('admin-pass-partidos').value = '';
    document.getElementById('admin-error-partidos').classList.remove('show');
    document.getElementById('admin-modal-partidos').classList.add('show');
    setTimeout(() => document.getElementById('admin-pass-partidos').focus(), 100);
}

function cerrarModalAdminPartidos() {
    document.getElementById('admin-modal-partidos').classList.remove('show');
}

function activarModoAdminPartidos() {
    modoAdminPartidos = true;
    document.getElementById('admin-bar-partidos').classList.add('show');
    document.getElementById('admin-btn-partidos').style.display = 'none';
}

async function verificarAdminPartidos() {
    if (!MP_esAdmin()) return;
    const error = document.getElementById('admin-error-partidos');
    const pass = document.getElementById('admin-pass-partidos').value;
    error.classList.remove('show');
    const r = await MP_rpc('admin_activar', { p_password: pass });
    if (r.ok) {
        cerrarModalAdminPartidos();
        activarModoAdminPartidos();
        renderTodo();
    } else {
        error.textContent = r.error === 'credenciales_invalidas' ? 'Contraseña incorrecta.' : MP_textoError(r.error);
        error.classList.add('show');
    }
}

function desactivarModoAdminPartidos() {
    modoAdminPartidos = false;
    document.getElementById('admin-bar-partidos').classList.remove('show');
    document.getElementById('admin-btn-partidos').style.display = '';
    document.querySelectorAll('.admin-card-controls').forEach(c => c.remove());
    renderTodo();
}

async function salirAdminPartidos() {
    await MP_rpc('admin_salir');
    desactivarModoAdminPartidos();
}

// Si el servidor rechaza una escritura porque el permiso de admin caducó, se sale del modo admin
function manejarErrorAdmin(err, mensajePorDefecto) {
    const codigo = err && (err.code === '42501' ? 'solo_admin' : (err.error || null));
    if (err && (err.code === '42501' || err.error === 'solo_admin')) {
        desactivarModoAdminPartidos();
        mostrarToast('El modo admin caducó (dura 2 horas). Actívalo de nuevo.', true);
        return;
    }
    mostrarToast(codigo ? MP_textoError(codigo) : mensajePorDefecto, true);
}

/* ------------------------------------------------------------
   2. CONTROLES POR PARTIDO
   ------------------------------------------------------------ */
function botonAdmin(id, texto, clase, alHacerClic) {
    const b = document.createElement('button');
    if (id) b.id = id;
    b.type = 'button';
    b.className = 'btn-admin-mini ' + clase;
    b.textContent = texto;
    b.addEventListener('click', alHacerClic);
    return b;
}

// Fila de botones de admin debajo de cada partido
function renderControlesAdminTodasLasCards() {
    document.querySelectorAll('.match-card').forEach(card => {
        const cardId = card.id;
        if (document.getElementById('admin-controls-' + cardId)) return;

        const controles = document.createElement('div');
        controles.id = 'admin-controls-' + cardId;
        controles.className = 'admin-card-controls show';
        controles.append(
            botonAdmin('lock-card-' + cardId, 'Bloquear', 'btn-lock', () => toggleBloqueoCard(cardId)),
            botonAdmin(null, 'Resultado', 'btn-resultado', () => abrirModalResultado(cardId)),
            botonAdmin(null, 'Editar', 'btn-editar-partido', () => abrirModalPartido(cardId)),
            botonAdmin(null, 'Quitar', 'btn-quitar-partido', () => eliminarPartido(cardId))
        );
        card.appendChild(controles);
        aplicarBloqueoCard(cardId);
    });
}

async function toggleBloqueoCard(cardId) {
    const actual = !!estadoPartidos[cardId]?.bloqueado;
    try {
        const { error } = await db.from('partidos_estado').upsert({
            card_id: cardId,
            bloqueado: !actual
        }, { onConflict: 'card_id' });
        if (error) throw error;
        estadoPartidos[cardId] = { ...(estadoPartidos[cardId] || {}), card_id: cardId, bloqueado: !actual };
        aplicarBloqueoCard(cardId);
        actualizarTarjeta(cardId);
    } catch (err) {
        console.error('Error actualizando bloqueo:', err);
        manejarErrorAdmin(err, 'Error al actualizar el bloqueo.');
    }
}

/* ------------------------------------------------------------
   3. CREAR Y EDITAR PARTIDOS (nombres, fecha y hora, imágenes)
   ------------------------------------------------------------ */
let partidoEnEdicion = null;

function avisarFaltaSQL() {
    mostrarToast('No se pudo leer la tabla “partidos”. Ejecuta el SQL nuevo en Supabase (supabase_v2_migracion.sql).', true);
}

/* ---------- Tipo de partido en el formulario del admin: equipos o jugadores ---------- */
function categoriaPorDefecto(deporte) {
    return (CATEGORIAS_JUGADOR[deporte] || CATEGORIAS_JUGADOR.futbol)[0].clave;
}

// Ajusta textos, etiquetas y selector de categoría según el tipo elegido
function actualizarFormularioPartido() {
    const p = partidoEnEdicion;
    if (!p) return;
    const jugadores = p.tipo === 'jugadores';
    const deporte = DEPORTES[p.deporte];

    document.getElementById('pm-tipo-equipos').setAttribute('aria-pressed', String(!jugadores));
    document.getElementById('pm-tipo-jugadores').setAttribute('aria-pressed', String(jugadores));
    document.getElementById('pm-categoria-fila').hidden = !jugadores;
    const auto = document.getElementById('pm-auto');
    if (auto) auto.hidden = jugadores;   // los partidos de jugadores no tienen resultado automático

    const selector = document.getElementById('pm-categoria');
    selector.textContent = '';
    (CATEGORIAS_JUGADOR[p.deporte] || []).forEach(c => selector.add(new Option(c.etiqueta.charAt(0).toUpperCase() + c.etiqueta.slice(1), c.clave)));
    if (jugadores) selector.value = p.categoria || categoriaPorDefecto(p.deporte);

    document.getElementById('pm-subtitulo').textContent = jugadores
        ? 'Dos jugadores de ' + deporte.etiqueta.toLowerCase() + ': el usuario elige quién hará más'
        : 'Cambia los nombres, la hora y las imágenes de los equipos';
    document.getElementById('pm-local-etiqueta').textContent = jugadores ? 'Primer jugador' : 'Equipo local';
    document.getElementById('pm-visitante-etiqueta').textContent = jugadores ? 'Segundo jugador' : 'Equipo visitante';
    document.getElementById('pm-local-nombre').placeholder = jugadores ? 'Nombre del jugador' : 'Nombre del equipo';
    document.getElementById('pm-visitante-nombre').placeholder = jugadores ? 'Nombre del jugador' : 'Nombre del equipo';
    const textoImagen = jugadores ? 'Cambiar foto' : 'Cambiar imagen';
    document.getElementById('pm-local-imagen').textContent = textoImagen;
    document.getElementById('pm-visitante-imagen').textContent = textoImagen;
    document.getElementById('pm-local-preview').classList.toggle('team-logo--jugador', jugadores);
    document.getElementById('pm-visitante-preview').classList.toggle('team-logo--jugador', jugadores);
}

function elegirTipoPartido(tipo) {
    if (!partidoEnEdicion) return;
    partidoEnEdicion.tipo = tipo;
    if (tipo === 'jugadores' && !partidoEnEdicion.categoria) partidoEnEdicion.categoria = categoriaPorDefecto(partidoEnEdicion.deporte);
    actualizarFormularioPartido();
}

function pintarVistaPrevia(idElemento, logo) {
    aplicarLogo(document.getElementById(idElemento), logo);
}

function mostrarErrorPartido(texto) {
    const e = document.getElementById('pm-error');
    e.textContent = texto || '';
    e.classList.toggle('show', !!texto);
}

// cardId = null partido nuevo del deporte que se está viendo
function abrirModalPartido(cardId) {
    if (!partidosCargadosDeSupabase) { avisarFaltaSQL(); return; }

    const existente = cardId ? buscarPartido(cardId) : null;
    partidoEnEdicion = existente
        ? { ...existente }
        : { card_id: null, deporte: deporteActivo, tipo: 'equipos', categoria: null, local: '', visitante: '', local_logo: null, visitante_logo: null, hora: '', inicia_en: null };
    if (!partidoEnEdicion.tipo) partidoEnEdicion.tipo = 'equipos';

    document.getElementById('partido-modal-titulo').textContent = existente
        ? 'Editar partido'
        : 'Nuevo partido de ' + DEPORTES[partidoEnEdicion.deporte].etiqueta.toLowerCase();
    document.getElementById('pm-inicia').value = MP_Tiempo.aCampoLocal(inicioMs(partidoEnEdicion));
    document.getElementById('pm-hora').value = partidoEnEdicion.hora || '';
    document.getElementById('pm-local-nombre').value = partidoEnEdicion.local || '';
    document.getElementById('pm-visitante-nombre').value = partidoEnEdicion.visitante || '';
    pintarVistaPrevia('pm-local-preview', partidoEnEdicion.local_logo);
    pintarVistaPrevia('pm-visitante-preview', partidoEnEdicion.visitante_logo);
    actualizarFormularioPartido();
    mostrarErrorPartido('');
    prepararAutomatico(existente);
    document.getElementById('modal-partido').classList.add('show');
}

function cerrarModalPartido() {
    document.getElementById('modal-partido').classList.remove('show');
    partidoEnEdicion = null;
}

async function guardarPartido() {
    const p = partidoEnEdicion;
    if (!p) return;

    const local = document.getElementById('pm-local-nombre').value.trim();
    const visitante = document.getElementById('pm-visitante-nombre').value.trim();
    const horaTexto = document.getElementById('pm-hora').value.trim();
    const campoInicio = document.getElementById('pm-inicia').value;
    const inicioEn = MP_Tiempo.deCampoLocal(campoInicio);
    const jugadores = p.tipo === 'jugadores';
    const sujeto = jugadores ? 'jugadores' : 'equipos';
    if (!local || !visitante) { mostrarErrorPartido('Escribe el nombre de los dos ' + sujeto + '.'); return; }
    if (local.toLowerCase() === visitante.toLowerCase()) { mostrarErrorPartido('Los dos ' + sujeto + ' deben ser distintos.'); return; }
    if (campoInicio && inicioEn == null) { mostrarErrorPartido('La fecha y hora no son válidas.'); return; }
    if (jugadores) p.categoria = document.getElementById('pm-categoria').value || categoriaPorDefecto(p.deporte);

    // Resultado automático (solo partidos de equipos)
    const fuenteAuto = jugadores ? '' : document.getElementById('pm-auto-fuente').value;
    const idAuto = document.getElementById('pm-auto-id').value.trim();
    if (fuenteAuto) {
        if (!/^[0-9]{1,20}$/.test(idAuto)) { mostrarErrorPartido('Escribe el ID del partido en la API o elígelo con "Buscar partidos próximos".'); return; }
        if (inicioEn == null) { mostrarErrorPartido('Para el resultado automático hace falta la fecha y hora de inicio.'); return; }
    }

    const esNuevo = !p.card_id;
    const fila = {
        card_id: p.card_id || ('m-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)),
        deporte: p.deporte,
        local: local,
        visitante: visitante,
        local_logo: p.local_logo || null,
        visitante_logo: p.visitante_logo || null,
        // Con fecha real el texto se genera solo; sin ella se usa el texto libre
        hora: inicioEn != null ? MP_Tiempo.formatoFecha(inicioEn) : horaTexto,
        inicia_en: inicioEn != null ? new Date(inicioEn).toISOString() : null,
        orden: esNuevo ? (Math.max(0, ...partidos.map(x => x.orden || 0)) + 1) : (p.orden || 0),
        tipo: p.tipo,
        categoria: jugadores ? p.categoria : null
    };

    // Solo se tocan las columnas nuevas si hace falta, así sigue funcionando aunque aún no se haya ejecutado el SQL v3
    if (fuenteAuto || p.api_fuente) {
        fila.api_fuente = fuenteAuto || null;
        fila.api_id = fuenteAuto ? idAuto : null;
    }

    const btn = document.getElementById('btn-guardar-partido');
    btn.disabled = true;
    btn.textContent = 'Guardando...';
    try {
        const { error } = await db.from('partidos').upsert(fila, { onConflict: 'card_id' });
        if (error) throw error;

        // El servidor anota la fecha de modificación; se pide para que la caché de logos siga al día
        const { data: actual } = await db.from('partidos').select('actualizado,created_at').eq('card_id', fila.card_id).maybeSingle();
        if (actual) { fila.actualizado = actual.actualizado; fila.created_at = actual.created_at; }

        const i = partidos.findIndex(x => x.card_id === fila.card_id);
        if (i >= 0) partidos[i] = { ...partidos[i], ...fila }; else partidos.push(fila);
        partidos = ordenarPartidos(partidos);
        guardarCachePartidos();

        // Si se creó en un deporte, se muestra en ese deporte
        if (esNuevo) { deporteActivo = fila.deporte; vistaActiva = 'proximos'; }
        cerrarModalPartido();
        renderTodo();
        mostrarToast(esNuevo ? 'Partido creado' : 'Partido actualizado');
    } catch (err) {
        console.error('Error guardando partido:', err);
        if (err.code === '42501') {
            cerrarModalPartido();
            manejarErrorAdmin(err);
        } else {
            const faltaV3 = /api_fuente|api_id/i.test(String(err.message || ''));
            const faltaSQL = faltaV3 || /tipo|categoria|inicia_en|actualizado/i.test(String(err.message || ''));
            mostrarErrorPartido(faltaSQL
                ? (faltaV3 ? 'Falta ejecutar v3_sincronizacion.sql en Supabase.' : 'Falta ejecutar el SQL nuevo en Supabase (supabase_v2_migracion.sql).')
                : 'No se pudo guardar: ' + (err.message || err));
        }
    } finally {
        btn.disabled = false;
        btn.textContent = 'Guardar';
    }
}

/* ------------------------------------------------------------
   4. QUITAR UN PARTIDO Y RESETEAR LAS PREDICCIONES
   ------------------------------------------------------------ */
// Quita un partido con sus predicciones y su estado; opcionalmente resta los puntos que dio
async function eliminarPartido(cardId) {
    if (!partidosCargadosDeSupabase) { avisarFaltaSQL(); return; }
    const m = buscarPartido(cardId);
    if (!m) return;

    const seguro = await MP_Dialogos.confirmar({
        titulo: 'Quitar el partido',
        mensaje: m.local + ' vs ' + m.visitante + '\n\nSe borrarán también las predicciones de todos para este partido.',
        aceptar: 'Quitar partido',
        peligro: true
    });
    if (!seguro) return;

    let restarPuntos = false;
    if (estadoPartidos[cardId]?.resuelto) {
        const eleccion = await MP_Dialogos.elegir({
            titulo: '¿Qué hago con los puntos?',
            mensaje: 'Este partido ya tenía resultado y repartió puntos en la tabla de posiciones.\n\nSi cancelas, el partido no se quita.',
            opciones: [
                { texto: 'Dejar los puntos como están', valor: 'dejar' },
                { texto: 'Restar esos puntos de la tabla', valor: 'restar', peligro: true }
            ]
        });
        if (!eleccion) return;
        restarPuntos = eleccion === 'restar';
    }

    mostrarCargando('Quitando partido...');
    const r = await MP_rpc('admin_eliminar_partido', { p_card: cardId, p_restar_puntos: restarPuntos });
    ocultarCargando();
    if (!r.ok) {
        console.error('Error quitando partido:', r);
        manejarErrorAdmin({ error: r.error }, 'Error al quitar el partido.');
        return;
    }

    partidos = partidos.filter(x => x.card_id !== cardId);
    guardarCachePartidos();
    delete estadoPartidos[cardId];
    delete prediccionesGuardadas[cardId];
    delete puntosMios[cardId];
    guardarLocal(STORAGE_KEY, JSON.stringify(prediccionesGuardadas));
    renderTodo();
    mostrarToast('Partido quitado');
}

/* ---------- Resetear las predicciones de todos ---------- */
async function resetearPredicciones() {
    let total = 0, jugadores = 0;
    try {
        const { data, error } = await db.from('predicciones').select('usuario');
        if (error) throw error;
        total = (data || []).length;
        jugadores = new Set((data || []).map(r => r.usuario)).size;
    } catch (err) {
        console.error('Error contando predicciones:', err);
        mostrarToast('No se pudo leer las predicciones.', true);
        return;
    }

    const eleccion = await MP_Dialogos.elegir({
        titulo: 'Resetear las predicciones de todos',
        mensaje: 'Se borrarán ' + total + ' predicciones de ' + jugadores +
            ' jugadores (todos los deportes) y se reabrirán todos los partidos, sin bloqueo ni resultado.\n\nEsto no se puede deshacer. ¿Qué hago con los puntos de la tabla de posiciones?',
        opciones: [
            { texto: 'Resetear y conservar los puntos', valor: 'conservar', peligro: true },
            { texto: 'Resetear y poner los puntos en 0', valor: 'cero', peligro: true }
        ]
    });
    if (!eleccion) return;
    const puntosACero = eleccion === 'cero';

    mostrarCargando('Reseteando predicciones...');
    const r = await MP_rpc('admin_resetear', { p_puntos_a_cero: puntosACero });
    ocultarCargando();
    if (!r.ok) {
        console.error('Error reseteando predicciones:', r);
        manejarErrorAdmin({ error: r.error }, 'Error al resetear. Revisa la conexión e inténtalo de nuevo.');
        return;
    }

    prediccionesGuardadas = {};
    guardarLocal(STORAGE_KEY, JSON.stringify(prediccionesGuardadas));
    estadoPartidos = {};
    puntosMios = {};
    renderTodo();
    mostrarToast('Predicciones reseteadas' + (puntosACero ? ' y puntos en 0' : ''));
}

/* ------------------------------------------------------------
   5. RESULTADO Y REPARTO DE PUNTOS
   El cálculo lo hace la base de datos (calificar_partido): una sola llamada,
   atómica. Si algo falla a mitad no queda ningún punto repartido a medias.
   ------------------------------------------------------------ */
let cardResultadoActual = null;

function abrirModalResultado(cardId) {
    const m = buscarPartido(cardId);
    if (!m) return;
    cardResultadoActual = cardId;
    const max = (DEPORTES[m.deporte] || DEPORTES.futbol).maxMarcador;
    document.getElementById('resultado-titulo').textContent = m.local + ' vs ' + m.visitante;
    document.getElementById('resultado-nombre-local').textContent = m.local;
    document.getElementById('resultado-nombre-visitante').textContent = m.visitante;
    const estado = estadoPartidos[cardId];
    const inputLocal = document.getElementById('resultado-goles-local');
    const inputVisitante = document.getElementById('resultado-goles-visitante');
    const jugadores = esDeJugadores(m);
    inputLocal.max = jugadores ? 150 : max;
    inputVisitante.max = jugadores ? 150 : max;
    document.getElementById('resultado-subtitulo').textContent = jugadores
        ? 'Ingresa cuántos ' + textoCategoria(m.categoria) + ' hizo cada jugador'
        : 'Ingresa el resultado final';
    inputLocal.value = estado?.resultado_local ?? 0;
    inputVisitante.value = estado?.resultado_visitante ?? 0;
    document.getElementById('modal-resultado').classList.add('show');
}

function cerrarModalResultado() {
    document.getElementById('modal-resultado').classList.remove('show');
}

async function confirmarResultado() {
    const cardId = cardResultadoActual;
    const m = buscarPartido(cardId);
    const dep = DEPORTES[m?.deporte] || DEPORTES.futbol;
    const gl = parseInt(document.getElementById('resultado-goles-local').value);
    const gv = parseInt(document.getElementById('resultado-goles-visitante').value);
    if (isNaN(gl) || isNaN(gv) || gl < 0 || gv < 0) { mostrarToast('Ingresa un resultado válido.', true); return; }
    // En partidos de jugadores sí se permite igualdad: nadie suma ni resta
    if (!esDeJugadores(m) && !dep.permiteEmpate && gl === gv) { mostrarToast('En ' + dep.etiqueta.toLowerCase() + ' no hay empates.', true); return; }

    const btn = document.getElementById('btn-confirmar-resultado');
    btn.disabled = true;
    btn.textContent = 'Guardando...';

    const r = await MP_rpc('calificar_partido', { p_card: cardId, p_gl: gl, p_gv: gv });
    btn.disabled = false;
    btn.textContent = 'Guardar resultado';

    if (!r.ok) {
        console.error('Error guardando resultado:', r);
        cerrarModalResultado();
        manejarErrorAdmin({ error: r.error }, 'Error al guardar el resultado.');
        return;
    }

    estadoPartidos[cardId] = { card_id: cardId, bloqueado: true, resuelto: true, resultado_local: gl, resultado_visitante: gv };
    cerrarModalResultado();
    renderTodo();
    mostrarToast('Resultado guardado y puntos actualizados');
    cargarMisPredicciones();
}

/* ------------------------------------------------------------
   6. IMÁGENES DE EQUIPOS
   El admin elige una foto; se reduce a 256×256 (se ve completa, sin recortar)
   y se guarda como texto en la tabla `partidos`, sin servicios extra.
   256 px se ve nítido en pantallas de alta densidad con el logo a 64–88 px.
   ------------------------------------------------------------ */
function reducirImagen(archivo, lado = 256) {
    return new Promise((resolve, reject) => {
        if (!archivo || !String(archivo.type).startsWith('image/')) {
            reject(new Error('El archivo no es una imagen.'));
            return;
        }
        const url = URL.createObjectURL(archivo);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            const lienzo = document.createElement('canvas');
            lienzo.width = lienzo.height = lado;
            const ctx = lienzo.getContext('2d');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            const escala = Math.min(lado / img.naturalWidth, lado / img.naturalHeight);
            const w = img.naturalWidth * escala, h = img.naturalHeight * escala;
            ctx.drawImage(img, (lado - w) / 2, (lado - h) / 2, w, h);
            resolve(lienzo.toDataURL('image/webp', 0.9));
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('No se pudo leer la imagen.'));
        };
        img.src = url;
    });
}

function configurarSelectorTipo() {
    document.getElementById('pm-tipo-equipos').addEventListener('click', () => elegirTipoPartido('equipos'));
    document.getElementById('pm-tipo-jugadores').addEventListener('click', () => elegirTipoPartido('jugadores'));
}

function configurarSubidaDeImagenes() {
    [['local', 'pm-local-file'], ['visitante', 'pm-visitante-file']].forEach(([lado, idInput]) => {
        const input = document.getElementById(idInput);
        if (!input) return;
        input.addEventListener('change', async () => {
            const archivo = input.files[0];
            input.value = '';
            if (!archivo || !partidoEnEdicion) return;
            try {
                const dataUrl = await reducirImagen(archivo);
                partidoEnEdicion[lado + '_logo'] = dataUrl;
                pintarVistaPrevia('pm-' + lado + '-preview', dataUrl);
                mostrarErrorPartido('');
            } catch (err) {
                mostrarErrorPartido(err.message || 'No se pudo usar esa imagen.');
            }
        });
    });
}


/* ------------------------------------------------------------
   7. RESULTADOS AUTOMÁTICOS (función "sync-resultados" de Supabase)
   El partido se enlaza con su id en la API deportiva. Cuando termina, el servidor
   pone el resultado y reparte los puntos. La clave de la API nunca llega al navegador.
   ------------------------------------------------------------ */
const FUENTES_AUTO = {
    futbol:     { valor: 'football-data', etiqueta: 'Automático: Champions, Liga española o Premier' },
    beisbol:    { valor: 'mlb',           etiqueta: 'Automático: MLB' },
    baloncesto: { valor: 'balldontlie',   etiqueta: 'Automático: NBA' }
};

async function llamarFuncionSync(cuerpo) {
    let r;
    try {
        r = await fetch(SUPABASE_URL + '/functions/v1/sync-resultados', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, 'x-mp-token': MP_token() || '' },
            body: JSON.stringify(cuerpo)
        });
    } catch (e) {
        return { error: 'sin_conexion' };
    }
    let datos = {};
    try { datos = await r.json(); } catch (_) { /* respuesta sin cuerpo */ }
    if (r.status === 404 && !datos.error) return { error: 'funcion_no_publicada' };
    return datos;
}

function textoErrorSync(d) {
    switch (d && d.error) {
        case 'sin_conexion': return 'No hay conexión con Supabase.';
        case 'funcion_no_publicada': return 'La función "sync-resultados" todavía no está publicada en Supabase.';
        case 'no_autorizado': return 'Tu modo admin venció. Sal y vuelve a entrar como admin.';
        case 'falta_clave': return 'Falta guardar el secreto ' + d.clave + ' en Supabase (Edge Functions > Secrets).';
        case 'fallo_interno': return 'La función falló: ' + (d.detalle || 'error interno');
        default: return 'No se pudo completar: ' + ((d && (d.detalle || d.error)) || 'error desconocido');
    }
}

function prepararAutomatico(existente) {
    const p = partidoEnEdicion;
    const caja = document.getElementById('pm-auto');
    const jugadores = p.tipo === 'jugadores';
    caja.hidden = jugadores;
    const sel = document.getElementById('pm-auto-fuente');
    sel.textContent = '';
    sel.add(new Option('Manual (yo pongo el resultado)', ''));
    const f = FUENTES_AUTO[p.deporte];
    if (f) sel.add(new Option(f.etiqueta, f.valor));
    document.getElementById('pm-auto-id').value = '';
    document.getElementById('pm-auto-lista').hidden = true;
    sel.value = '';
    cambiarFuenteAuto();
    if (existente && !jugadores) {
        // Las columnas nuevas se piden aparte para que la carga normal de partidos no dependa del SQL v3
        db.from('partidos').select('api_fuente,api_id').eq('card_id', existente.card_id).maybeSingle().then(({ data }) => {
            if (!data || !data.api_fuente || partidoEnEdicion !== p) return;
            p.api_fuente = data.api_fuente;
            if (![...sel.options].some(o => o.value === data.api_fuente)) sel.add(new Option(data.api_fuente, data.api_fuente));
            sel.value = data.api_fuente;
            document.getElementById('pm-auto-id').value = data.api_id || '';
            cambiarFuenteAuto();
        });
    }
}

function cambiarFuenteAuto() {
    const activo = !!document.getElementById('pm-auto-fuente').value;
    document.getElementById('pm-auto-campos').hidden = !activo;
}

async function buscarPartidosApi() {
    const fuente = document.getElementById('pm-auto-fuente').value;
    if (!fuente) return;
    const btn = document.getElementById('btn-auto-buscar');
    btn.disabled = true;
    btn.textContent = 'Buscando...';
    const campo = document.getElementById('pm-inicia').value;
    const desde = MP_Tiempo.deCampoLocal(campo);
    const d = await llamarFuncionSync({ accion: 'buscar', fuente, desde: desde != null ? new Date(desde).toISOString() : undefined });
    btn.disabled = false;
    btn.textContent = 'Buscar partidos próximos';
    if (!d.partidos) { mostrarErrorPartido(textoErrorSync(d)); return; }
    mostrarErrorPartido('');
    const lista = document.getElementById('pm-auto-lista');
    lista.textContent = '';
    lista.add(new Option(d.partidos.length ? 'Elige un partido (' + d.partidos.length + ')' : 'No hay partidos próximos en esas fechas', ''));
    d.partidos.forEach(m => {
        const o = new Option(MP_Tiempo.formatoFecha(Date.parse(m.inicio)) + ' — ' + m.local + ' vs ' + m.visitante + (m.competicion ? ' (' + m.competicion + ')' : ''), m.id);
        o.dataset.inicio = m.inicio; o.dataset.local = m.local; o.dataset.visitante = m.visitante;
        lista.add(o);
    });
    lista.hidden = false;
}

function elegirPartidoApi() {
    const lista = document.getElementById('pm-auto-lista');
    const o = lista.selectedOptions[0];
    if (!o || !o.value) return;
    document.getElementById('pm-auto-id').value = o.value;
    if (o.dataset.inicio) document.getElementById('pm-inicia').value = MP_Tiempo.aCampoLocal(Date.parse(o.dataset.inicio));
    // Los nombres solo se rellenan si están vacíos (la API los trae en inglés; tú puedes dejarlos en español)
    const l = document.getElementById('pm-local-nombre'), v = document.getElementById('pm-visitante-nombre');
    if (!l.value.trim()) l.value = o.dataset.local;
    if (!v.value.trim()) v.value = o.dataset.visitante;
}

async function sincronizarAhora() {
    const btn = document.getElementById('btn-sync-ahora');
    btn.disabled = true;
    const d = await llamarFuncionSync({ accion: 'sync' });
    btn.disabled = false;
    if (!d.ok) { mostrarToast(textoErrorSync(d), true); return; }
    mostrarToast(d.revisados === 0
        ? 'No hay partidos automáticos esperando resultado'
        : 'Revisados ' + d.revisados + ', calificados ' + d.calificados + (d.errores ? ', con ' + d.errores + ' error(es): mira el Registro' : ''));
    if (d.calificados) { await refrescar(); }
}

async function abrirRegistroSync() {
    const caja = document.getElementById('sync-lista');
    caja.textContent = 'Cargando...';
    document.getElementById('modal-sync').classList.add('show');
    const r = await MP_rpc('admin_sync_registro');
    caja.textContent = '';
    if (!r.ok) {
        caja.textContent = r.error === 'solo_admin' ? 'Activa el modo admin para ver el registro.' : 'Falta ejecutar v3_sincronizacion.sql en Supabase.';
        return;
    }
    const filas = r.data || [];
    if (!filas.length) { caja.textContent = 'Todavía no hay movimientos.'; return; }
    filas.forEach(f => {
        const linea = document.createElement('div');
        linea.className = 'sync-fila sync-fila--' + f.nivel;
        const cuando = document.createElement('span');
        cuando.className = 'sync-fila__hora';
        cuando.textContent = MP_Tiempo.formatoFecha(Date.parse(f.momento));
        const texto = document.createElement('span');
        texto.textContent = f.mensaje;
        linea.append(cuando, texto);
        caja.appendChild(linea);
    });
}
