/* ============================================================
   LOGROS — rachas e insignias del perfil
   ------------------------------------------------------------
   Funciones puras (sin acceso a la página) para poder probarlas.
   Una "racha" cuenta predicciones acertadas seguidas (puntos > 0);
   los empates de jugadores (0 puntos) no la rompen ni la suman.
   ============================================================ */

// items: [{ puntos, clave }] con `clave` = orden cronológico (menor = más antiguo). Solo cuentan las calificadas.
function calcularRachas(items) {
    const lista = items
        .filter(p => p.puntos != null && p.puntos !== 0)
        .sort((a, b) => a.clave - b.clave);
    let actual = 0, mejor = 0, corrida = 0;
    lista.forEach(p => {
        if (p.puntos > 0) { corrida++; mejor = Math.max(mejor, corrida); } else { corrida = 0; }
    });
    for (let i = lista.length - 1; i >= 0 && lista[i].puntos > 0; i--) actual++;
    return { actual, mejor };
}

const _svgLogro = c => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + c + '</svg>';

const ICONOS_INSIGNIA = {
    primer:   _svgLogro('<polyline points="20 6 9 17 4 12"/>'),
    exacta:   _svgLogro('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
    racha3:   _svgLogro('<path d="M12 2c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>'),
    racha5:   _svgLogro('<polygon points="12 2 15 9 22 9.5 17 14.5 18.5 22 12 18 5.5 22 7 14.5 2 9.5 9 9"/>'),
    diez:     _svgLogro('<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="7" y1="9" x2="17" y2="9"/><line x1="7" y1="13" x2="17" y2="13"/><line x1="7" y1="17" x2="13" y2="17"/>'),
    lider:    _svgLogro('<path d="M6 9H4a2 2 0 0 1-2-2V5h4"/><path d="M18 9h2a2 2 0 0 0 2-2V5h-4"/><path d="M6 3h12v6a6 6 0 0 1-12 0z"/><line x1="12" y1="15" x2="12" y2="19"/><line x1="8" y1="21" x2="16" y2="21"/>'),
};

// datos: { predicciones (total), mas3 (exactas), aciertos, mejorRacha, esLider }
function calcularInsignias(datos) {
    return [
        { clave: 'primer', titulo: 'Primer acierto',  descripcion: 'Acierta una predicción',          obtenida: datos.aciertos >= 1 },
        { clave: 'exacta', titulo: 'Marcador exacto', descripcion: 'Clava un resultado exacto (+3)',  obtenida: datos.mas3 >= 1 },
        { clave: 'racha3', titulo: 'Racha de 3',      descripcion: 'Acierta 3 seguidas',              obtenida: datos.mejorRacha >= 3 },
        { clave: 'racha5', titulo: 'Racha de 5',      descripcion: 'Acierta 5 seguidas',              obtenida: datos.mejorRacha >= 5 },
        { clave: 'diez',   titulo: '10 predicciones', descripcion: 'Haz 10 predicciones',             obtenida: datos.predicciones >= 10 },
        { clave: 'lider',  titulo: 'Líder',           descripcion: 'Ve primero en la tabla',          obtenida: !!datos.esLider },
    ];
}
