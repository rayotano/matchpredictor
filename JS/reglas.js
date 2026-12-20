/* ============================================================
   REGLAS DE PUNTUACIÓN — compartidas por partidos.js y perfil.js
   ------------------------------------------------------------
   Fútbol y béisbol (marcador exacto):
       +3 marcador exacto · +1 solo el ganador/empate · −1 fallo
   Baloncesto (rangos de 5 puntos, p. ej. 105–109):
       +3 ganador y los dos rangos · +1 solo el ganador · −1 fallo

   Jugadores (quién hace más goles, asistencias, puntos, triples, hits o ponches):
       +1 si aciertas el jugador · −1 si fallas · 0 si hay empate en la estadística

   Una predicción de baloncesto se guarda así:
       gl / gv  = inicio del rango de cada equipo
       marcador = "105-109 | 95-99 | L"  (L = gana local, V = visitante)
   ============================================================ */
const ANCHO_RANGO = 5;
const RANGO_MINIMO = 40;    // primer rango que se ofrece: 40–44
const RANGO_MAXIMO = 195;   // último rango que se ofrece: 195–199

function textoRango(inicio) {
    return inicio + '–' + (inicio + ANCHO_RANGO - 1);
}

function codificarRangos(gl, gv, ganador) {
    const tramo = n => n + '-' + (n + ANCHO_RANGO - 1);
    return tramo(gl) + ' | ' + tramo(gv) + ' | ' + ganador;
}

// Devuelve { gl, gv, ganador } o null si no es una predicción por rangos
function leerRangos(marcador) {
    const m = /^(\d+)-\d+ \| (\d+)-\d+ \| ([LV])$/.exec(String(marcador || ''));
    return m ? { gl: Number(m[1]), gv: Number(m[2]), ganador: m[3] } : null;
}

/* ---------- Partidos de jugadores (cuál de dos jugadores hace más de algo) ----------
   Se guarda como "JUG:L:goles" (L = el primer jugador, V = el segundo)        */
const CATEGORIAS_JUGADOR = {
    futbol:     [{ clave: 'goles', etiqueta: 'goles' }, { clave: 'asistencias', etiqueta: 'asistencias' }],
    baloncesto: [{ clave: 'puntos', etiqueta: 'puntos' }, { clave: 'triples', etiqueta: 'triples' }],
    beisbol:    [{ clave: 'hits', etiqueta: 'hits' }, { clave: 'ponches', etiqueta: 'ponches (pitcher)' }],
};

function textoCategoria(clave) {
    for (const lista of Object.values(CATEGORIAS_JUGADOR)) {
        const c = lista.find(x => x.clave === clave);
        if (c) return c.etiqueta;
    }
    return clave || '';
}

function codificarJugador(ganador, categoria) {
    return 'JUG:' + ganador + ':' + categoria;
}

// Devuelve { ganador, categoria } o null si no es una predicción de jugadores
function leerJugador(marcador) {
    const m = /^JUG:([LV]):([a-z]+)$/.exec(String(marcador || ''));
    return m ? { ganador: m[1], categoria: m[2] } : null;
}

// Texto para mostrar una predicción
function describirPrediccion(marcador, local, visitante) {
    const j = leerJugador(marcador);
    if (j) return { principal: j.ganador === 'L' ? local : visitante, detalle: 'Más ' + textoCategoria(j.categoria) };
    const r = leerRangos(marcador);
    if (!r) return { principal: marcador, detalle: '' };
    return {
        principal: textoRango(r.gl) + ' / ' + textoRango(r.gv),
        detalle: 'Gana ' + (r.ganador === 'L' ? local : visitante)
    };
}

// Puntos que gana o pierde una predicción frente al resultado real (gl - gv)
function calcularPuntos(pred, gl, gv) {
    const real = Math.sign(gl - gv);
    if (leerJugador(pred.marcador)) {
        if (real === 0) return 0;
        return (leerJugador(pred.marcador).ganador === 'L' ? 1 : -1) === real ? 1 : -1;
    }
    const r = leerRangos(pred.marcador);
    if (r) {
        if ((r.ganador === 'L' ? 1 : -1) !== real) return -1;
        const dentro = (puntos, inicio) => puntos >= inicio && puntos < inicio + ANCHO_RANGO;
        return dentro(gl, r.gl) && dentro(gv, r.gv) ? 3 : 1;
    }
    if (pred.gl === gl && pred.gv === gv) return 3;
    return Math.sign(pred.gl - pred.gv) === real ? 1 : -1;
}
