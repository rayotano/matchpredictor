/* ============================================================
   PARTIDOS — partidos.html  (núcleo)
   ------------------------------------------------------------
   Este archivo se reparte en tres para que sea más fácil de mantener
   (los tres comparten las mismas variables globales):
     · partidos.js        → lo que ve cualquier jugador (este archivo)
     · partidos-admin.js  → modo administrador: crear/editar partidos, resultados...
     · comunidad.js       → ventana "Ver predicciones" de todos al cerrar un partido

   Índice de este archivo:
     1. Deportes y partidos (se leen de la tabla `partidos` de Supabase)
     2. Estado de sesión, caché local y cola sin conexión
     3. Predicciones del usuario (modal, guardado, quitar, botones)
     4. Estado de partidos (cierre por hora / bloqueo / resultado)
     5. Cuenta regresiva, aviso de cierre y refresco automático
   ============================================================ */

/* ------------------------------------------------------------
   1. DEPORTES Y PARTIDOS
   Los partidos viven en Supabase (tabla `partidos`) y el admin los
   crea y edita desde la propia página. Si no hay conexión se muestran
   los de la última vez (caché local).
   ------------------------------------------------------------ */
const DEPORTES = {
    futbol:     { etiqueta: 'Fútbol',     titulo: 'Fútbol',     maxMarcador: 20,  permiteEmpate: true  },
    baloncesto: { etiqueta: 'Baloncesto', titulo: 'Baloncesto', maxMarcador: 250, permiteEmpate: false, porRangos: true },
    beisbol:    { etiqueta: 'Béisbol',    titulo: 'Béisbol',    maxMarcador: 50,  permiteEmpate: false },
};

// Ayudas para leer/escribir en el dispositivo sin romper la página si el navegador lo bloquea
// (modo privado, almacenamiento lleno...)
function leerLocal(clave, defecto) {
    try { const v = localStorage.getItem(clave); return v == null ? defecto : v; } catch (e) { return defecto; }
}
function guardarLocal(clave, valor) {
    try { localStorage.setItem(clave, valor); } catch (e) { /* sin espacio o bloqueado: no pasa nada */ }
}
function leerLocalJSON(clave, defecto) {
    try { const v = JSON.parse(localStorage.getItem(clave)); return v == null ? defecto : v; } catch (e) { return defecto; }
}


const PARTIDOS_CACHE_KEY = 'fw_partidos_cache';
const DEPORTE_KEY = 'fw_deporte_activo';
const VISTA_KEY = 'fw_vista_partidos';
const REFRESCO_MS = 30000;            // cada cuánto se actualiza la página sola
const AVISO_CIERRE_MS = 60 * 60 * 1000; // "te falta predecir" aparece 1 hora antes

// Columnas "ligeras" de partidos: sin los logos (que pesan), para no volver a bajarlos si no cambiaron
const COLUMNAS_PARTIDO = 'card_id,deporte,tipo,categoria,local,visitante,hora,inicia_en,orden,created_at,actualizado';

let partidos = [];                          // lista completa (todos los deportes)
let partidosCargadosDeSupabase = false;     // false = se está usando caché o respaldo
let deporteActivo = (() => {
    const guardado = leerLocal(DEPORTE_KEY, '');
    return DEPORTES[guardado] ? guardado : 'futbol';
})();
let vistaActiva = leerLocal(VISTA_KEY, '') === 'finalizados' ? 'finalizados' : 'proximos';
let cargaInicialTerminada = false;          // false = todavía no se sabe si hay partidos (se muestran "esqueletos")
let errorDeCarga = false;                   // true = no se pudo leer la lista y no hay caché

// Fecha de inicio en milisegundos (o null si el partido no tiene hora real)
function inicioMs(m) {
    const t = m && m.inicia_en ? Date.parse(m.inicia_en) : NaN;
    return isNaN(t) ? null : t;
}

function porInicio(a, b) {
    const ta = inicioMs(a), tb = inicioMs(b);
    if (ta != null && tb != null && ta !== tb) return ta - tb;
    if (ta != null && tb == null) return -1;
    if (ta == null && tb != null) return 1;
    return ((a.orden || 0) - (b.orden || 0)) || String(a.created_at || '').localeCompare(String(b.created_at || ''));
}

function ordenarPartidos(lista) {
    return [...lista].sort(porInicio);
}

function buscarPartido(cardId) {
    return partidos.find(p => p.card_id === cardId) || null;
}

function leerCachePartidos() {
    const c = leerLocalJSON(PARTIDOS_CACHE_KEY, null);
    return Array.isArray(c) ? c : null;
}

function guardarCachePartidos() {
    guardarLocal(PARTIDOS_CACHE_KEY, JSON.stringify(partidos));
}

// Pide a Supabase solo lo que cambió. Devuelve true si algo cambió respecto a lo que ya se veía.
async function cargarPartidos() {
    const antes = JSON.stringify(partidos);
    try {
        let { data, error } = await db.from('partidos').select(COLUMNAS_PARTIDO).order('orden', { ascending: true });
        if (error && /inicia_en|actualizado|column/i.test(String(error.message || ''))) {
            // La base de datos todavía no tiene las columnas nuevas: se lee todo como antes
            ({ data, error } = await db.from('partidos').select('*').order('orden', { ascending: true }));
        }
        if (error) throw error;

        const previos = new Map(partidos.map(p => [p.card_id, p]));
        const faltanLogos = [];
        const lista = (data || []).map(p => {
            if ('local_logo' in p) return p;                       // ya vino completo
            const antes = previos.get(p.card_id);
            if (antes && 'local_logo' in antes && antes.actualizado === p.actualizado) {
                return { ...p, local_logo: antes.local_logo, visitante_logo: antes.visitante_logo };   // logos sin cambios: no se bajan
            }
            faltanLogos.push(p.card_id);
            return { ...p, local_logo: null, visitante_logo: null };
        });

        for (let i = 0; i < faltanLogos.length; i += 15) {
            const trozo = faltanLogos.slice(i, i + 15);
            const { data: logos, error: errLogos } = await db.from('partidos').select('card_id,local_logo,visitante_logo').in('card_id', trozo);
            if (errLogos) throw errLogos;
            (logos || []).forEach(l => {
                const p = lista.find(x => x.card_id === l.card_id);
                if (p) { p.local_logo = l.local_logo; p.visitante_logo = l.visitante_logo; }
            });
        }

        partidos = ordenarPartidos(lista);
        partidosCargadosDeSupabase = true;
        errorDeCarga = false;
        guardarCachePartidos();
    } catch (err) {
        console.error('Error cargando partidos de Supabase (se usa la caché):', err);
        partidosCargadosDeSupabase = false;
        errorDeCarga = true;
    }
    const cambio = JSON.stringify(partidos) !== antes;
    if (!cargaInicialTerminada) { cargaInicialTerminada = true; return true; }   // salir de los "esqueletos"
    return cambio;
}

/* ---------- Dibujo de pestañas y tarjetas ---------- */

function renderPestanas() {
    const cont = document.getElementById('sport-tabs');
    cont.textContent = '';
    Object.entries(DEPORTES).forEach(([clave, dep]) => {
        const cantidad = partidos.filter(p => p.deporte === clave).length;
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.id = 'tab-' + clave;
        tab.className = 'sport-tab' + (clave === deporteActivo ? ' active' : '');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(clave === deporteActivo));

        const nombre = document.createElement('span');
        nombre.textContent = dep.etiqueta;
        const total = document.createElement('span');
        total.className = 'sport-tab-count';
        total.textContent = cantidad;

        tab.append(nombre, total);
        tab.addEventListener('click', () => cambiarDeporte(clave));
        cont.appendChild(tab);
    });
}

function cambiarDeporte(clave) {
    if (!DEPORTES[clave] || clave === deporteActivo) return;
    deporteActivo = clave;
    guardarLocal(DEPORTE_KEY, clave);
    renderTodo();
}

function cambiarVista(vista) {
    if (vista === vistaActiva) return;
    vistaActiva = vista;
    guardarLocal(VISTA_KEY, vista);
    renderTodo();
}

// Un partido está finalizado cuando el admin ya cargó su resultado
function esFinalizado(m) {
    const e = estadoPartidos[m.card_id];
    return !!(e && e.resuelto && e.resultado_local != null && e.resultado_visitante != null);
}

// Pestañas "Próximos / Finalizados" del deporte que se está viendo
function renderVistas(proximos, finalizados) {
    const cont = document.getElementById('vista-tabs');
    if (!cont) return;
    cont.textContent = '';
    [['proximos', 'Próximos', proximos.length], ['finalizados', 'Finalizados', finalizados.length]].forEach(([clave, texto, n]) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.id = 'vista-' + clave;
        tab.className = 'vista-tab' + (clave === vistaActiva ? ' active' : '');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(clave === vistaActiva));
        const t = document.createElement('span');
        t.textContent = texto;
        const c = document.createElement('span');
        c.className = 'sport-tab-count';
        c.textContent = n;
        tab.append(t, c);
        tab.addEventListener('click', () => cambiarVista(clave));
        cont.appendChild(tab);
    });
}

// Fondo de imagen de un equipo (ruta o imagen subida); se limpian comillas para no romper el CSS
function aplicarLogo(elemento, logo, nombre) {
    elemento.style.backgroundImage = logo ? 'url("' + String(logo).replace(/["\\\r\n]/g, '') + '")' : '';
    // Sin imagen: se muestran las iniciales del equipo en lugar de un cuadro negro
    const iniciales = logo ? '' : String(nombre || '').trim().split(/\s+/).slice(0, 2).map(p => p.charAt(0)).join('').toUpperCase();
    elemento.classList.toggle('team-logo--iniciales', !!iniciales);
    if (iniciales) elemento.dataset.iniciales = iniciales; else delete elemento.dataset.iniciales;
}

function esDeJugadores(m) {
    return !!m && m.tipo === 'jugadores';
}

function crearEquipo(nombre, logo, esJugador) {
    const equipo = document.createElement('div');
    equipo.className = 'team';
    const imagen = document.createElement('div');
    imagen.className = 'team-logo' + (esJugador ? ' team-logo--jugador' : '');
    aplicarLogo(imagen, logo, esJugador ? '' : nombre);
    const texto = document.createElement('span');
    texto.textContent = nombre;
    equipo.append(imagen, texto);
    return equipo;
}

function crearBotonPredecir(cardId) {
    const boton = document.createElement('button');
    boton.className = 'predict-btn';
    boton.id = 'btn-' + cardId;
    boton.textContent = 'Predecir';
    boton.addEventListener('click', () => abrirModal(cardId));
    return boton;
}

// Texto de la hora de un partido: la fecha real si la tiene, si no el texto libre
function textoHora(m) {
    const t = inicioMs(m);
    if (t != null && window.MP_Tiempo) return MP_Tiempo.formatoFecha(t);
    return m.hora || '';
}

function crearTarjeta(m) {
    const tarjeta = document.createElement('div');
    const jugadores = esDeJugadores(m);
    tarjeta.className = 'match-card' + (jugadores ? ' match-card--jugadores' : '');
    tarjeta.id = m.card_id;

    const info = document.createElement('div');
    info.className = 'match-info';
    if (jugadores) {
        const categoria = document.createElement('div');
        categoria.className = 'match-categoria';
        categoria.textContent = 'Más ' + textoCategoria(m.categoria);
        info.appendChild(categoria);
    } else {
        // Reserva la misma línea que ocupa la categoría en las tarjetas de jugadores
        const hueco = document.createElement('div');
        hueco.className = 'match-categoria match-categoria--hueco';
        hueco.setAttribute('aria-hidden', 'true');
        hueco.textContent = '\u00a0';
        info.appendChild(hueco);
    }
    const vs = document.createElement('div');
    vs.className = 'vs';
    vs.textContent = 'VS';
    const hora = document.createElement('div');
    hora.className = 'match-time';
    hora.textContent = textoHora(m);

    // Zona de estado de tamaño fijo: cuenta regresiva, resultado, puntos o "pendiente".
    // Siempre ocupa el mismo alto, así todas las tarjetas miden lo mismo.
    const extra = document.createElement('div');
    extra.className = 'match-extra';
    extra.id = 'extra-' + m.card_id;

    info.append(vs, hora, crearBotonPredecir(m.card_id), extra);

    tarjeta.append(crearEquipo(m.local, m.local_logo, jugadores), info, crearEquipo(m.visitante, m.visitante_logo, jugadores));
    return tarjeta;
}

// Tarjeta "de mentira" mientras llegan los partidos (evita ver la página vacía)
function crearEsqueleto() {
    const t = document.createElement('div');
    t.className = 'match-card match-card--esqueleto';
    t.setAttribute('aria-hidden', 'true');
    t.innerHTML = '<div class="esq esq--logo"></div><div class="esq-centro"><div class="esq esq--linea"></div><div class="esq esq--linea esq--corta"></div><div class="esq esq--boton"></div></div><div class="esq esq--logo"></div>';
    return t;
}

function renderPartidos() {
    const dep = DEPORTES[deporteActivo];
    document.getElementById('titulo-seccion').textContent = dep.titulo;

    const delDeporte = partidos.filter(p => p.deporte === deporteActivo);
    const proximos = delDeporte.filter(m => !esFinalizado(m)).sort(porInicio);
    const finalizados = delDeporte.filter(esFinalizado).sort((a, b) => -porInicio(a, b));
    renderVistas(proximos, finalizados);

    const grid = document.getElementById('matches-grid');
    grid.textContent = '';

    const lista = vistaActiva === 'finalizados' ? finalizados : proximos;
    if (!lista.length && !cargaInicialTerminada) {
        for (let i = 0; i < 3; i++) grid.appendChild(crearEsqueleto());
        return;
    }
    if (!lista.length && errorDeCarga && !partidos.length) {
        const fallo = document.createElement('div');
        fallo.className = 'empty-state';
        fallo.id = 'error-carga';
        const texto = document.createElement('p');
        texto.textContent = 'No se pudieron cargar los partidos. Revisa tu conexión.';
        const reintentar = document.createElement('button');
        reintentar.type = 'button';
        reintentar.className = 'btn-secondary empty-state__btn';
        reintentar.textContent = 'Reintentar';
        reintentar.addEventListener('click', async () => { reintentar.disabled = true; await refrescar(); });
        fallo.append(texto, reintentar);
        grid.appendChild(fallo);
        return;
    }
    if (!lista.length) {
        const vacio = document.createElement('div');
        vacio.className = 'empty-state';
        vacio.id = 'sin-partidos';
        vacio.textContent = vistaActiva === 'finalizados'
            ? 'Todavía no hay partidos finalizados de ' + dep.etiqueta.toLowerCase() + '.'
            : 'No hay partidos próximos de ' + dep.etiqueta.toLowerCase() + '.' +
              (modoAdminPartidos ? ' Usa “Nuevo partido” para agregar el primero.' : '');
        grid.appendChild(vacio);
        return;
    }
    lista.forEach(m => grid.appendChild(crearTarjeta(m)));
}

// Dibuja todo y vuelve a pintar predicciones, bloqueos y puntos sobre las tarjetas
function renderTodo() {
    renderPestanas();
    renderPartidos();
    repintarEstadoTarjetas();
}

// Aplica sobre las tarjetas lo que ya se sabe: predicciones, bloqueos, resultados y controles admin
function repintarEstadoTarjetas() {
    document.querySelectorAll('.match-card').forEach(tarjeta => {
        const cardId = tarjeta.id;
        const pred = prediccionesGuardadas[cardId];
        if (pred) marcarPrediccionEnBoton(cardId, pred.marcador);
        else restaurarBotonPredecir(cardId);
        aplicarBloqueoCard(cardId);
    });
    if (modoAdminPartidos) renderControlesAdminTodasLasCards();
    actualizarAvisoCierre();
}

/* ------------------------------------------------------------
   2. ESTADO DE SESIÓN, CACHÉ LOCAL Y COLA SIN CONEXIÓN
   ------------------------------------------------------------ */
let modoAdminPartidos = false;
let estadoPartidos = {}; // card_id -> { bloqueado, resuelto, resultado_local, resultado_visitante }
let puntosMios = {};     // card_id -> puntos que gané o perdí en ese partido

const usuarioActivo = leerLocal('fw_usuario_activo', '');
if (!usuarioActivo || !MP_token()) window.location.href = 'index.html';

const STORAGE_KEY = 'fw_predicciones_' + usuarioActivo;
const COLA_KEY = 'fw_cola_' + usuarioActivo;
let prediccionesGuardadas = (() => { const g = leerLocalJSON(STORAGE_KEY, {}); return g && typeof g === 'object' && !Array.isArray(g) ? g : {}; })();

// Predicciones hechas sin conexión que todavía no se enviaron
let colaPendiente = (() => {
    const c = leerLocalJSON(COLA_KEY, []); return Array.isArray(c) ? c : [];
})();

function guardarCola() {
    guardarLocal(COLA_KEY, JSON.stringify(colaPendiente));
}

function estaPendiente(cardId) {
    return colaPendiente.some(x => x.card_id === cardId);
}

// Si había predicciones sin enviar, se vuelven a mostrar encima de lo que diga el servidor
function aplicarColaSobrePredicciones() {
    colaPendiente.forEach(item => {
        if (item.op === 'guardar') {
            prediccionesGuardadas[item.card_id] = { marcador: item.marcador, local: item.local, visitante: item.visitante };
        } else {
            delete prediccionesGuardadas[item.card_id];
        }
    });
}

function esErrorDeRed(error) {
    if (!navigator.onLine) return true;
    return /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String((error && error.message) || error || ''));
}

let cardActual = null;
let localActual = '';
let visitanteActual = '';
let esCambio = false;

document.addEventListener('DOMContentLoaded', async () => {
    // Se pinta enseguida con la caché local (funciona sin conexión) y luego se actualiza
    partidos = leerCachePartidos() || [];
    if (partidos.length) cargaInicialTerminada = true;   // con caché se pinta enseguida, sin esqueletos
    aplicarColaSobrePredicciones();
    renderTodo();
    configurarSubidaDeImagenes();
    configurarSelectorTipo();
    configurarRangos();

    // La sesión se comprueba en el servidor (y de paso se toma su hora); si ya no vale, se vuelve al inicio
    const sesion = await MP_verificarSesion();
    if (!sesion) return;
    if (sesion.admin_activo) activarModoAdminPartidos();
    renderTodo();

    await refrescar();
    iniciarRefrescoAutomatico();
});

/* ------------------------------------------------------------
   3. PREDICCIONES DEL USUARIO
   ------------------------------------------------------------ */

// Mis predicciones y mis puntos (una sola consulta). Supabase es la fuente de verdad: lo que no esté
// allí ya no es una predicción (por ejemplo, si la quitaste desde otro dispositivo o el admin la reseteó).
async function cargarMisPredicciones() {
    try {
        const { data, error } = await db
            .from('predicciones')
            .select('card_id, local, visitante, marcador, gl, gv, puntos')
            .eq('usuario', usuarioActivo);
        if (error) throw error;

        const enServidor = {};
        const puntos = {};
        (data || []).forEach(row => {
            enServidor[row.card_id] = {
                marcador: row.marcador || (row.gl + ' - ' + row.gv),
                local: row.local,
                visitante: row.visitante
            };
            if (row.puntos != null) puntos[row.card_id] = row.puntos;
        });
        prediccionesGuardadas = enServidor;
        puntosMios = puntos;
        aplicarColaSobrePredicciones();

        // Sincronizar caché local para que funcione offline la próxima vez
        guardarLocal(STORAGE_KEY, JSON.stringify(prediccionesGuardadas));
        repintarEstadoTarjetas();
    } catch (err) {
        console.error('Error cargando mis predicciones:', err);
    }
}

function abrirModal(cardId) {
    const m = buscarPartido(cardId);
    if (!m) return;
    if (estaCerrado(cardId)) {
        mostrarToast('Las predicciones para este partido están cerradas.', true);
        aplicarBloqueoCard(cardId);
        return;
    }
    cardActual = cardId;
    localActual = m.local;
    visitanteActual = m.visitante;

    document.getElementById('modal-titulo').textContent = m.local + ' vs ' + m.visitante;
    document.getElementById('nombre-local').textContent = m.local;
    document.getElementById('nombre-visitante').textContent = m.visitante;

    const dep = DEPORTES[m.deporte] || DEPORTES.futbol;
    document.getElementById('goles-local').max = dep.maxMarcador;
    document.getElementById('goles-visitante').max = dep.maxMarcador;

    // Jugadores: se elige uno de los dos. Baloncesto usa rangos; los demás deportes, marcador exacto
    const jugadores = esDeJugadores(m);
    const porRangos = !jugadores && !!dep.porRangos;
    document.getElementById('entrada-jugador').hidden = !jugadores;
    document.getElementById('entrada-marcador').hidden = jugadores || porRangos;
    document.getElementById('entrada-rangos').hidden = !porRangos;
    document.getElementById('modal-subtitulo').textContent = jugadores
        ? 'Elige quién hará más ' + textoCategoria(m.categoria)
        : porRangos
            ? 'Elige el rango de puntos de cada equipo'
            : 'Ingresa tu predicción de marcador';
    if (porRangos) prepararRangos(m, prediccionesGuardadas[cardId]?.marcador);
    if (jugadores) prepararJugadores(m, prediccionesGuardadas[cardId]?.marcador);

    // Verificar si ya hay predicción previa
    const predAnterior = prediccionesGuardadas[cardId];
    const divAnterior = document.getElementById('prediccion-anterior');
    const btnConfirmar = document.getElementById('btn-confirmar');

    if (predAnterior) {
        esCambio = true;
        divAnterior.classList.add('show');
        const texto = describirPrediccion(predAnterior.marcador, m.local, m.visitante);
        document.getElementById('texto-anterior').textContent =
            texto.detalle ? texto.principal + ' (' + texto.detalle + ')' : texto.principal;
        btnConfirmar.textContent = 'Actualizar';
        // Pre-llenar con valores anteriores (los marcadores exactos; los jugadores ya se marcaron arriba)
        if (!jugadores && !porRangos) {
            const partes = predAnterior.marcador.split('-');
            document.getElementById('goles-local').value = partes[0]?.trim() || 0;
            document.getElementById('goles-visitante').value = partes[1]?.trim() || 0;
        }
    } else {
        esCambio = false;
        divAnterior.classList.remove('show');
        btnConfirmar.textContent = 'Confirmar';
        document.getElementById('goles-local').value = 0;
        document.getElementById('goles-visitante').value = 0;
    }

    // El botón "Quitar predicción" solo aparece si ya hay una predicción hecha
    document.getElementById('btn-quitar').classList.toggle('show', esCambio);

    document.getElementById('modal').classList.add('show');
}

function cerrarModal() {
    document.getElementById('modal').classList.remove('show');
}

/* ---------- Partidos de jugadores: elegir uno de los dos ---------- */
function prepararJugadores(partido, marcadorAnterior) {
    const anterior = leerJugador(marcadorAnterior);
    document.getElementById('jugador-nombre-local').textContent = partido.local;
    document.getElementById('jugador-nombre-visitante').textContent = partido.visitante;
    aplicarLogo(document.getElementById('jugador-foto-local'), partido.local_logo, '');
    aplicarLogo(document.getElementById('jugador-foto-visitante'), partido.visitante_logo, '');
    document.querySelectorAll('input[name="jugador"]').forEach(radio => {
        radio.checked = anterior?.ganador === radio.value;
    });
}

/* ---------- Baloncesto: predicción por rangos ---------- */
function configurarRangos() {
    ['rango-local', 'rango-visitante'].forEach(id => {
        const select = document.getElementById(id);
        select.add(new Option('Elegir', ''));
        for (let n = RANGO_MINIMO; n <= RANGO_MAXIMO; n += ANCHO_RANGO) {
            select.add(new Option(textoRango(n), String(n)));
        }
        select.addEventListener('change', actualizarGanador);
    });
}

function prepararRangos(partido, marcadorAnterior) {
    const anterior = leerRangos(marcadorAnterior);
    document.getElementById('rango-nombre-local').textContent = partido.local;
    document.getElementById('rango-nombre-visitante').textContent = partido.visitante;
    document.getElementById('ganador-nombre-local').textContent = partido.local;
    document.getElementById('ganador-nombre-visitante').textContent = partido.visitante;
    document.getElementById('rango-local').value = anterior ? String(anterior.gl) : '';
    document.getElementById('rango-visitante').value = anterior ? String(anterior.gv) : '';
    document.querySelectorAll('input[name="ganador"]').forEach(radio => {
        radio.checked = anterior?.ganador === radio.value;
    });
    actualizarGanador();
}

// Si los dos rangos coinciden hay que elegir ganador; si no, gana el rango más alto
function actualizarGanador() {
    const local = document.getElementById('rango-local').value;
    const visitante = document.getElementById('rango-visitante').value;
    const completo = local !== '' && visitante !== '';
    const iguales = completo && local === visitante;
    document.getElementById('elegir-ganador').hidden = !iguales;

    const aviso = document.getElementById('ganador-automatico');
    aviso.hidden = !completo || iguales;
    if (!aviso.hidden) {
        const id = Number(local) > Number(visitante) ? 'rango-nombre-local' : 'rango-nombre-visitante';
        aviso.textContent = 'Gana ' + document.getElementById(id).textContent;
    }
}

function leerEleccionRangos() {
    const local = document.getElementById('rango-local').value;
    const visitante = document.getElementById('rango-visitante').value;
    if (local === '' || visitante === '') return { error: 'Elige el rango de los dos equipos.' };

    const gl = Number(local);
    const gv = Number(visitante);
    if (gl !== gv) return { gl, gv, ganador: gl > gv ? 'L' : 'V' };

    const marcado = document.querySelector('input[name="ganador"]:checked');
    if (!marcado) return { error: 'Los rangos son iguales: elige quién gana.' };
    return { gl, gv, ganador: marcado.value };
}

// Cuadro de "guardando..." mientras se habla con Supabase
function mostrarCargando(texto) {
    document.getElementById('sending-text').textContent = texto;
    document.getElementById('sending-overlay').classList.add('show');
}

function ocultarCargando() {
    document.getElementById('sending-overlay').classList.remove('show');
}

// Envía una predicción. Devuelve { ok } | { red } (sin conexión) | { rechazada } (el servidor no la admite) | { fallo }
async function enviarPrediccion(fila) {
    try {
        const { error } = await db.from('predicciones').upsert(fila, { onConflict: 'usuario,card_id' });
        if (!error) return { ok: true };
        if (esErrorDeRed(error)) return { red: true };
        if (error.code === '42501' || /row-level security|prediccion_invalida|partido_inexistente/i.test(String(error.message || ''))) {
            return { rechazada: true, error };
        }
        console.error('Error guardando predicción en Supabase:', error);
        return { fallo: true, error };
    } catch (e) {
        return { red: true };
    }
}

async function enviarQuitar(cardId) {
    try {
        const { error } = await db.from('predicciones').delete()
            .eq('usuario', usuarioActivo).eq('card_id', cardId).is('puntos', null);
        if (!error) return { ok: true };
        if (esErrorDeRed(error)) return { red: true };
        return { fallo: true, error };
    } catch (e) {
        return { red: true };
    }
}

// Deja la operación en la cola (la última de cada partido reemplaza a las anteriores)
function encolar(item) {
    colaPendiente = colaPendiente.filter(x => x.card_id !== item.card_id);
    colaPendiente.push(item);
    guardarCola();
}

async function confirmarPrediccion() {
    const m = buscarPartido(cardActual);
    const dep = DEPORTES[m?.deporte] || DEPORTES.futbol;
    // Validar antes de cerrar el modal para que el usuario pueda corregir
    let gl, gv, marcador;
    if (esDeJugadores(m)) {
        const marcado = document.querySelector('input[name="jugador"]:checked');
        if (!marcado) {
            mostrarToast('Elige a uno de los dos jugadores.', true);
            return;
        }
        gl = marcado.value === 'L' ? 1 : 0;
        gv = marcado.value === 'V' ? 1 : 0;
        marcador = codificarJugador(marcado.value, m.categoria);
    } else if (dep.porRangos) {
        const eleccion = leerEleccionRangos();
        if (eleccion.error) {
            mostrarToast('' + eleccion.error, true);
            return;
        }
        ({ gl, gv } = eleccion);
        marcador = codificarRangos(gl, gv, eleccion.ganador);
    } else {
        gl = parseInt(document.getElementById('goles-local').value);
        gv = parseInt(document.getElementById('goles-visitante').value);
        const fueraDeRango = v => isNaN(v) || v < 0 || v > dep.maxMarcador;
        if (fueraDeRango(gl) || fueraDeRango(gv)) {
            mostrarToast('Ingresa un marcador válido (0 a ' + dep.maxMarcador + ').', true);
            return;
        }
        if (!dep.permiteEmpate && gl === gv) {
            mostrarToast('En ' + dep.etiqueta.toLowerCase() + ' no hay empates.', true);
            return;
        }
        marcador = gl + ' - ' + gv;
    }

    // El reloj puede haber llegado a la hora de cierre mientras el modal estaba abierto
    if (estaCerrado(cardActual)) {
        cerrarModal();
        mostrarToast('Las predicciones para este partido ya cerraron.', true);
        aplicarBloqueoCard(cardActual);
        return;
    }

    const cardId = cardActual;
    const fila = { usuario: usuarioActivo, card_id: cardId, local: localActual, visitante: visitanteActual, gl, gv, marcador, puntos: null };
    cerrarModal();
    mostrarCargando('Realizando predicción...');

    const r = await enviarPrediccion(fila);
    ocultarCargando();

    if (r.ok || r.red) {
        // Guardar predicción localmente (también sirve cuando no hay conexión)
        prediccionesGuardadas[cardId] = { marcador, local: localActual, visitante: visitanteActual };
        guardarLocal(STORAGE_KEY, JSON.stringify(prediccionesGuardadas));
        if (r.red) {
            encolar({ op: 'guardar', card_id: cardId, marcador, gl, gv, local: localActual, visitante: visitanteActual });
            mostrarToast('Sin conexión: tu predicción se enviará sola cuando vuelva internet.');
        } else {
            colaPendiente = colaPendiente.filter(x => x.card_id !== cardId);
            guardarCola();
            mostrarToast(esCambio ? 'Predicción actualizada' : 'Predicción realizada');
        }
        marcarPrediccionEnBoton(cardId, marcador);
        actualizarTarjeta(cardId);
    } else if (r.rechazada) {
        mostrarToast('El partido ya cerró: tu predicción no se guardó.', true);
        cargarEstadoPartidos();
        cargarMisPredicciones();
    } else {
        mostrarToast('Error al guardar la predicción.', true);
    }
}

// Quitar una predicción ya hecha (borra en Supabase y en la caché local)
async function quitarPrediccion() {
    const cardId = cardActual;
    if (!cardId) return;

    if (estaCerrado(cardId)) {
        cerrarModal();
        mostrarToast('Las predicciones para este partido están cerradas.', true);
        return;
    }
    // Si el partido ya fue calificado (tiene puntos), no se puede quitar
    if (puntosMios[cardId] != null) {
        cerrarModal();
        mostrarToast('Este partido ya fue calificado.', true);
        return;
    }
    const seguro = await MP_Dialogos.confirmar({
        titulo: 'Quitar tu predicción',
        mensaje: localActual + ' vs ' + visitanteActual,
        aceptar: 'Quitar predicción',
        peligro: true
    });
    if (!seguro) return;

    cerrarModal();
    mostrarCargando('Quitando predicción...');
    const r = await enviarQuitar(cardId);
    ocultarCargando();

    if (r.ok || r.red) {
        delete prediccionesGuardadas[cardId];
        guardarLocal(STORAGE_KEY, JSON.stringify(prediccionesGuardadas));
        if (r.red) {
            encolar({ op: 'quitar', card_id: cardId });
            mostrarToast('Sin conexión: se quitará cuando vuelva internet.');
        } else {
            colaPendiente = colaPendiente.filter(x => x.card_id !== cardId);
            guardarCola();
            mostrarToast('Predicción quitada');
        }
        restaurarBotonPredecir(cardId);
        actualizarTarjeta(cardId);
    } else {
        mostrarToast('Error al quitar la predicción.', true);
    }
}

// Envía lo que quedó pendiente por falta de conexión
let vaciandoCola = false;
async function vaciarCola() {
    if (vaciandoCola || !colaPendiente.length || !navigator.onLine) return;
    vaciandoCola = true;
    const rechazadas = [];
    let enviadas = 0;
    try {
        for (const item of [...colaPendiente]) {
            const r = item.op === 'guardar'
                ? await enviarPrediccion({ usuario: usuarioActivo, card_id: item.card_id, local: item.local, visitante: item.visitante, gl: item.gl, gv: item.gv, marcador: item.marcador, puntos: null })
                : await enviarQuitar(item.card_id);
            if (r.red) break;                                  // sigue sin conexión: se intenta más tarde
            colaPendiente = colaPendiente.filter(x => x !== item);
            if (r.ok) enviadas++;
            else if (r.rechazada) rechazadas.push(item);       // el partido cerró mientras tanto
        }
    } finally {
        guardarCola();
        vaciandoCola = false;
    }
    if (rechazadas.length) {
        const m = buscarPartido(rechazadas[0].card_id);
        mostrarToast('No se pudo enviar tu predicción' + (m ? ' de ' + m.local + ' vs ' + m.visitante : '') + ': el partido ya cerró.', true);
    } else if (enviadas) {
        mostrarToast(enviadas === 1 ? 'Se envió tu predicción pendiente' : 'Se enviaron tus ' + enviadas + ' predicciones pendientes');
    }
    if (enviadas || rechazadas.length) await cargarMisPredicciones();
    repintarEstadoTarjetas();
}

// Vuelve a poner el botón "Predecir" en lugar del marcador y el botón "Cambiar"
function restaurarBotonPredecir(cardId) {
    const area = document.getElementById('btn-area-' + cardId);
    if (!area) return;
    area.replaceWith(crearBotonPredecir(cardId));
    aplicarBloqueoCard(cardId);
}

function marcarPrediccionEnBoton(cardId, marcador) {
    if (!document.getElementById(cardId)) return;

    const m = buscarPartido(cardId);
    const bloqueado = estaCerrado(cardId);

    // Si todavía no existe el área de predicción, reemplaza el botón original "Predecir"
    let area = document.getElementById('btn-area-' + cardId);
    if (!area) {
        const btnOriginal = document.getElementById('btn-' + cardId);
        if (!btnOriginal) return;
        area = document.createElement('div');
        area.className = 'btns-prediccion';
        area.id = 'btn-area-' + cardId;
        btnOriginal.replaceWith(area);
    }

    const predicho = document.createElement('span');
    predicho.className = 'btn-predicho';
    const texto = describirPrediccion(marcador, m?.local, m?.visitante);
    predicho.textContent = texto.principal;
    predicho.title = m ? m.local + ' ' + texto.principal + ' ' + m.visitante : texto.principal;
    if (texto.detalle) {
        const detalle = document.createElement('small');
        detalle.textContent = texto.detalle;
        predicho.appendChild(detalle);
    }

    const cambiar = document.createElement('button');
    cambiar.className = 'btn-cambiar';
    cambiar.disabled = bloqueado;
    cambiar.textContent = bloqueado ? 'Cerrado' : 'Cambiar';
    cambiar.addEventListener('click', () => abrirModal(cardId));

    area.textContent = '';
    area.append(predicho, cambiar);
}

let temporizadorToast = null;
function mostrarToast(mensaje = 'Predicción enviada', esError = false) {
    const toast = document.getElementById('toast');
    clearTimeout(temporizadorToast);
    toast.textContent = mensaje;
    toast.style.background = esError ? 'var(--danger)' : 'var(--success)';
    toast.style.color = esError ? '#fff' : 'var(--primary-bg)';
    toast.classList.add('show');
    temporizadorToast = setTimeout(() => { toast.classList.remove('show'); }, esError ? 5000 : 3500);
}

function cerrarSesion() {
    MP_cerrarSesion();
}

/* ------------------------------------------------------------
   4. ESTADO DE PARTIDOS (cierre por hora / bloqueo / resultado)
   ------------------------------------------------------------ */
async function cargarEstadoPartidos() {
    try {
        const { data, error } = await db.from('partidos_estado').select('*');
        if (error) throw error;
        const antes = JSON.stringify(estadoPartidos);
        estadoPartidos = {};
        (data || []).forEach(row => { estadoPartidos[row.card_id] = row; });
        // Si cambió quién está finalizado hay que volver a repartir las tarjetas entre las pestañas
        if (JSON.stringify(estadoPartidos) !== antes) renderTodo(); else repintarEstadoTarjetas();
    } catch (err) {
        console.error('Error cargando estado de partidos:', err);
    }
}

// true si ya no se admiten predicciones: lo bloqueó el admin, ya tiene resultado o llegó la hora de inicio
// (la hora es la del servidor, no la del teléfono; el servidor lo vuelve a comprobar al guardar)
function estaCerrado(cardId) {
    const e = estadoPartidos[cardId];
    if (e && (e.bloqueado || e.resuelto)) return true;
    const t = inicioMs(buscarPartido(cardId));
    return t != null && MP_Tiempo.ahora() >= t;
}

function aplicarBloqueoCard(cardId) {
    const bloqueado = estaCerrado(cardId);

    const btnPredecir = document.getElementById('btn-' + cardId);
    if (btnPredecir) {
        btnPredecir.disabled = bloqueado;
        btnPredecir.textContent = bloqueado ? 'Cerrado' : 'Predecir';
    }
    const areaPred = document.getElementById('btn-area-' + cardId);
    if (areaPred) {
        const btnCambiar = areaPred.querySelector('.btn-cambiar');
        if (btnCambiar) {
            btnCambiar.disabled = bloqueado;
            btnCambiar.textContent = bloqueado ? 'Cerrado' : 'Cambiar';
        }
    }

    actualizarExtra(cardId);

    // Refrescar controles de admin si están visibles
    const btnLock = document.getElementById('lock-card-' + cardId);
    if (btnLock) {
        const bloqueadoManual = !!estadoPartidos[cardId]?.bloqueado;
        btnLock.textContent = bloqueadoManual ? 'Desbloquear' : 'Bloquear';
        btnLock.classList.toggle('locked', bloqueadoManual);
    }
}

// Todo lo que depende del estado de una tarjeta
function actualizarTarjeta(cardId) {
    if (prediccionesGuardadas[cardId]) marcarPrediccionEnBoton(cardId, prediccionesGuardadas[cardId].marcador);
    aplicarBloqueoCard(cardId);
}

function nuevoElemento(etiqueta, clase, texto, id) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto != null) el.textContent = texto;
    if (id) el.id = id;
    return el;
}

// Zona de estado bajo el botón: resultado y puntos / pendiente / esperando resultado / cuenta regresiva
// + enlace "Ver predicciones" cuando el partido ya cerró
function actualizarExtra(cardId) {
    const extra = document.getElementById('extra-' + cardId);
    if (!extra) return;
    const m = buscarPartido(cardId);
    const estado = estadoPartidos[cardId];
    const cerrado = estaCerrado(cardId);
    const tieneResultado = !!(cerrado && estado?.resuelto && estado?.resultado_local != null && estado?.resultado_visitante != null);
    extra.textContent = '';

    const fila = nuevoElemento('div', 'match-extra__fila');
    if (tieneResultado) {
        fila.appendChild(nuevoElemento('div', 'resultado-final', estado.resultado_local + ' - ' + estado.resultado_visitante, 'resultado-final-' + cardId));
        const puntos = puntosMios[cardId];
        if (puntos != null) {
            let clase = 'badge-menos1', texto = '−1';
            if (puntos === 3) { clase = 'badge-mas3'; texto = '+3'; }
            else if (puntos === 1) { clase = 'badge-mas1'; texto = '+1'; }
            else if (puntos === 0) { clase = 'badge-cero'; texto = '0'; }
            fila.appendChild(nuevoElemento('div', 'badge-puntos ' + clase, texto, 'badge-' + cardId));
        }
    } else if (estaPendiente(cardId)) {
        fila.appendChild(nuevoElemento('div', 'match-estado match-estado--pendiente', 'Pendiente de enviar', 'pendiente-' + cardId));
    } else if (cerrado) {
        fila.appendChild(nuevoElemento('div', 'match-estado', 'Esperando resultado', 'estado-' + cardId));
    } else if (inicioMs(m) != null) {
        const restante = inicioMs(m) - MP_Tiempo.ahora();
        fila.appendChild(nuevoElemento('div', 'match-estado match-cierre' + (restante <= AVISO_CIERRE_MS ? ' match-cierre--pronto' : ''),
            'Cierra en ' + MP_Tiempo.cuentaRegresiva(restante), 'cierre-' + cardId));
    }
    extra.appendChild(fila);

    const enlace = nuevoElemento('div', 'match-extra__fila');
    if (cerrado) {
        const boton = nuevoElemento('button', 'btn-comunidad', 'Ver predicciones', 'comunidad-' + cardId);
        boton.type = 'button';
        boton.addEventListener('click', () => abrirComunidad(cardId));
        enlace.appendChild(boton);
    }
    extra.appendChild(enlace);
}

/* ------------------------------------------------------------
   5. CUENTA REGRESIVA, AVISO DE CIERRE Y REFRESCO AUTOMÁTICO
   ------------------------------------------------------------ */

// Cada segundo: actualiza los "Cierra en ..." y cierra solas las tarjetas cuya hora llegó
function tic() {
    if (document.hidden) return;
    document.querySelectorAll('.match-card').forEach(tarjeta => {
        const cardId = tarjeta.id;
        const m = buscarPartido(cardId);
        const t = inicioMs(m);
        if (t == null) return;
        const etiqueta = document.getElementById('cierre-' + cardId);
        if (etiqueta) {
            const restante = t - MP_Tiempo.ahora();
            if (restante <= 0) { actualizarTarjeta(cardId); return; }   // llegó la hora: se cierra sola
            etiqueta.textContent = 'Cierra en ' + MP_Tiempo.cuentaRegresiva(restante);
            etiqueta.classList.toggle('match-cierre--pronto', restante <= AVISO_CIERRE_MS);
        }
    });
    actualizarAvisoCierre();
}

// Aviso superior: partidos que cierran en la próxima hora y todavía no has predicho
function actualizarAvisoCierre() {
    const aviso = document.getElementById('aviso-cierre');
    if (!aviso) return;
    if (!MP_apareceEnTabla(usuarioActivo)) { aviso.hidden = true; return; }   // la cuenta admin no juega
    const ahora = MP_Tiempo.ahora();
    const urgentes = partidos
        .filter(m => {
            const t = inicioMs(m);
            return t != null && t > ahora && t - ahora <= AVISO_CIERRE_MS && !estaCerrado(m.card_id) && !prediccionesGuardadas[m.card_id];
        })
        .sort(porInicio);
    if (!urgentes.length) { aviso.hidden = true; aviso.textContent = ''; return; }

    const primero = urgentes[0];
    const cuenta = MP_Tiempo.cuentaRegresiva(inicioMs(primero) - ahora);
    const texto = (urgentes.length === 1
        ? 'Te falta predecir ' + primero.local + ' vs ' + primero.visitante
        : 'Te faltan ' + urgentes.length + ' partidos por predecir. El primero: ' + primero.local + ' vs ' + primero.visitante) +
        ' — cierra en ' + cuenta;

    let span = aviso.querySelector('.aviso-cierre__texto');
    if (!span) {
        aviso.textContent = '';
        span = nuevoElemento('span', 'aviso-cierre__texto');
        const ir = nuevoElemento('button', 'aviso-cierre__ir', 'Ir', 'btn-ir-cierre');
        ir.type = 'button';
        ir.addEventListener('click', () => {
            const siguiente = aviso.dataset.card;
            if (siguiente) irAPartido(siguiente);
        });
        aviso.append(span, ir);
    }
    span.textContent = texto;
    aviso.dataset.card = primero.card_id;
    aviso.hidden = false;
}

// Cambia al deporte y a la pestaña del partido, lo muestra y lo resalta un momento
function irAPartido(cardId) {
    const m = buscarPartido(cardId);
    if (!m) return;
    deporteActivo = m.deporte;
    vistaActiva = esFinalizado(m) ? 'finalizados' : 'proximos';
    renderTodo();
    const tarjeta = document.getElementById(cardId);
    if (!tarjeta) return;
    tarjeta.scrollIntoView({ behavior: 'smooth', block: 'center' });
    tarjeta.classList.add('match-card--resaltada');
    setTimeout(() => tarjeta.classList.remove('match-card--resaltada'), 2500);
}

// Actualiza partidos, estado y mis predicciones. Se llama al abrir, cada 30 s y al volver a la pestaña.
let refrescando = false;
let ultimoRefresco = 0;
async function refrescar() {
    if (refrescando) return;
    refrescando = true;
    ultimoRefresco = Date.now();
    try {
        const [cambio] = await Promise.all([cargarPartidos(), cargarEstadoPartidos(), cargarMisPredicciones()]);
        if (cambio) renderTodo();
        await vaciarCola();
    } finally {
        refrescando = false;
    }
}

function iniciarRefrescoAutomatico() {
    setInterval(() => { if (!document.hidden) refrescar(); }, REFRESCO_MS);
    setInterval(tic, 1000);
    document.addEventListener('visibilitychange', async () => {
        if (document.hidden) return;
        if (Date.now() - ultimoRefresco > 5000) {
            const sesion = await MP_verificarSesion();   // si el admin lo eliminó, se cierra su sesión
            if (sesion) refrescar();
        }
    });
    window.addEventListener('online', () => { vaciarCola(); refrescar(); });
}
