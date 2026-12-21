/* ============================================================
   COMUNIDAD — "Ver predicciones" de todos cuando un partido cierra
   ------------------------------------------------------------
   Antes del cierre nadie ve las predicciones de los demás (lo impone
   el servidor). Al cerrar se muestra qué eligió cada jugador y el
   porcentaje que apostó por cada opción.
   Se carga después de partidos.js.
   ============================================================ */

// Opción general que eligió una predicción: 'L' (gana el primero), 'V' (gana el segundo) o 'E' (empate)
function opcionDePrediccion(marcador) {
    const j = leerJugador(marcador);
    if (j) return j.ganador;
    const r = leerRangos(marcador);
    if (r) return r.ganador;
    const m = /^(\d+) - (\d+)$/.exec(String(marcador || ''));
    if (!m) return null;
    const a = Number(m[1]), b = Number(m[2]);
    return a > b ? 'L' : a < b ? 'V' : 'E';
}

function cerrarComunidad() {
    document.getElementById('modal-comunidad').classList.remove('show');
}

async function abrirComunidad(cardId) {
    const m = buscarPartido(cardId);
    if (!m) return;
    const modal = document.getElementById('modal-comunidad');
    document.getElementById('comunidad-titulo').textContent = m.local + ' vs ' + m.visitante;
    const resumen = document.getElementById('comunidad-resumen');
    const lista = document.getElementById('comunidad-lista');
    const sub = document.getElementById('comunidad-subtitulo');
    resumen.textContent = '';
    lista.textContent = '';
    sub.textContent = 'Cargando...';
    modal.classList.add('show');

    let filas = [];
    try {
        const { data, error } = await db.from('predicciones').select('usuario, marcador, puntos').eq('card_id', cardId);
        if (error) throw error;
        filas = (data || []).filter(f => MP_apareceEnTabla(f.usuario));
    } catch (err) {
        console.error('Error cargando predicciones de todos:', err);
        sub.textContent = 'No se pudieron cargar las predicciones. Revisa tu conexión.';
        return;
    }

    if (!filas.length) { sub.textContent = 'Nadie hizo una predicción en este partido.'; return; }
    sub.textContent = filas.length === 1 ? '1 predicción' : filas.length + ' predicciones';

    // Porcentaje por opción
    const jugadores = esDeJugadores(m);
    const opciones = jugadores
        ? [['L', m.local], ['V', m.visitante]]
        : (m.deporte === 'futbol'
            ? [['L', 'Gana ' + m.local], ['E', 'Empate'], ['V', 'Gana ' + m.visitante]]
            : [['L', 'Gana ' + m.local], ['V', 'Gana ' + m.visitante]]);
    opciones.forEach(([clave, texto]) => {
        const n = filas.filter(f => opcionDePrediccion(f.marcador) === clave).length;
        const pct = Math.round(n * 100 / filas.length);
        const fila = nuevoElemento('div', 'comunidad-barra');
        const cab = nuevoElemento('div', 'comunidad-barra__cab');
        cab.append(nuevoElemento('span', null, texto), nuevoElemento('strong', null, pct + '% (' + n + ')'));
        const pista = nuevoElemento('div', 'comunidad-barra__pista');
        const relleno = nuevoElemento('div', 'comunidad-barra__relleno');
        relleno.style.width = pct + '%';
        pista.appendChild(relleno);
        fila.append(cab, pista);
        resumen.appendChild(fila);
    });

    // Quién eligió qué (los puntos solo aparecen cuando el partido ya está calificado)
    filas.sort((a, b) => String(a.usuario).localeCompare(String(b.usuario)));
    filas.forEach(f => {
        const item = nuevoElemento('li', 'comunidad-item' + (f.usuario === usuarioActivo ? ' comunidad-item--yo' : ''));
        const avatar = nuevoElemento('span', 'avatar', (String(f.usuario).trim().charAt(0) || '?').toUpperCase());
        if (window.MP_Avatares) window.MP_Avatares.pintar(avatar, f.usuario);
        const texto = describirPrediccion(f.marcador, m.local, m.visitante);
        const quien = nuevoElemento('div', 'comunidad-item__quien');
        quien.append(nuevoElemento('strong', null, f.usuario), nuevoElemento('span', null,
            texto.detalle ? texto.principal + ' · ' + texto.detalle : texto.principal));
        item.append(avatar, quien);
        if (f.puntos != null) {
            const clase = f.puntos === 3 ? 'badge-mas3' : f.puntos === 1 ? 'badge-mas1' : f.puntos === 0 ? 'badge-cero' : 'badge-menos1';
            item.appendChild(nuevoElemento('span', 'badge-puntos ' + clase, f.puntos > 0 ? '+' + f.puntos : f.puntos < 0 ? '−' + Math.abs(f.puntos) : '0'));
        }
        lista.appendChild(item);
    });
    if (window.MP_Avatares) window.MP_Avatares.sincronizar();
}
