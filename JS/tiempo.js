/* ============================================================
   TIEMPO — hora del servidor, hora de Cuba, formato de fechas y cuenta regresiva
   ------------------------------------------------------------
   El reloj del dispositivo puede estar mal. La app pregunta la hora
   al servidor (la devuelve sesion_valida) y guarda la diferencia;
   MP_Tiempo.ahora() es la hora "de verdad". Los partidos se cierran
   por esa hora (y el servidor lo comprueba otra vez al guardar).

   Todas las horas que se escriben y se muestran son HORA DE CUBA,
   sin importar la zona horaria configurada en el dispositivo.
   (Con la zona mal puesta, "4:00 p.m." se guardaba como otra hora.)
   ============================================================ */
(function () {
    const CLAVE = 'mp_desfase';
    let desfase = 0;
    try { desfase = Number(localStorage.getItem(CLAVE)) || 0; } catch (e) { /* ignorar */ }

    const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const dos = n => String(n).padStart(2, '0');

    const ZONA = 'America/Havana';
    const DIA_SEMANA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    let formateador = null;

    // Fecha y hora de un instante, vistas en Cuba
    function partes(ms) {
        if (!formateador) {
            formateador = new Intl.DateTimeFormat('en-US', {
                timeZone: ZONA, hourCycle: 'h23', weekday: 'short',
                year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
            });
        }
        const o = {};
        formateador.formatToParts(new Date(ms)).forEach(x => { o[x.type] = x.value; });
        return { a: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, dia: DIA_SEMANA[o.weekday] };
    }

    // Diferencia (ms) entre la hora de Cuba y UTC en ese instante
    function desplazamiento(ms) {
        const q = partes(ms);
        return Date.UTC(q.a, q.m - 1, q.d, q.h, q.mi) - Math.floor(ms / 60000) * 60000;
    }

    // Instante real (ms) de una fecha y hora escritas en hora de Cuba
    function deHoraCuba(a, m, d, h, mi) {
        const supuesto = Date.UTC(a, m - 1, d, h, mi);
        let t = supuesto - desplazamiento(supuesto);
        const d2 = desplazamiento(t);
        if (supuesto - d2 !== t) t = supuesto - d2;
        return t;
    }

    window.MP_Tiempo = {
        zona: ZONA,

        // ahoraServidor: ms del servidor; t0/t1: instantes local antes y después de la consulta
        sincronizar(ahoraServidor, t0, t1) {
            if (!ahoraServidor) return;
            const mitad = (t0 != null && t1 != null) ? (t0 + t1) / 2 : Date.now();
            desfase = Math.round(ahoraServidor - mitad);
            try { localStorage.setItem(CLAVE, String(desfase)); } catch (e) { /* ignorar */ }
        },
        desfase: () => desfase,
        ahora: () => Date.now() + desfase,

        // "Vie 18 dic, 1:30 p.m." (hora de Cuba)
        formatoFecha(ms) {
            const q = partes(ms);
            const h12 = q.h % 12 === 0 ? 12 : q.h % 12;
            return DIAS[q.dia] + ' ' + q.d + ' ' + MESES[q.m - 1] + ', ' +
                h12 + ':' + dos(q.mi) + ' ' + (q.h < 12 ? 'a.m.' : 'p.m.');
        },

        // "2 h 15 min", "12 min", "45 s", "1 d 3 h"
        cuentaRegresiva(msRestantes) {
            const s = Math.max(0, Math.floor(msRestantes / 1000));
            const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
            if (d >= 1) return d + ' d ' + h + ' h';
            if (h >= 1) return h + ' h ' + m + ' min';
            if (m >= 1) return m + ' min';
            return s + ' s';
        },

        // Para <input type="datetime-local">: ms <-> "2026-12-18T13:30" (hora de Cuba)
        aCampoLocal(ms) {
            if (!ms) return '';
            const q = partes(ms);
            return q.a + '-' + dos(q.m) + '-' + dos(q.d) + 'T' + dos(q.h) + ':' + dos(q.mi);
        },
        deCampoLocal(texto) {
            if (!texto) return null;
            const r = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(texto);
            if (!r) return null;
            const ms = deHoraCuba(+r[1], +r[2], +r[3], +r[4], +r[5]);
            return isNaN(ms) ? null : ms;
        },

        // Lunes 00:00 (hora de Cuba) de la semana que contiene a `ms`, y el lunes siguiente
        semana(ms) {
            const q = partes(ms);
            const atras = (q.dia + 6) % 7;                  // lunes = 0
            const lunes = new Date(Date.UTC(q.a, q.m - 1, q.d - atras));
            const sig = new Date(Date.UTC(q.a, q.m - 1, q.d - atras + 7));
            return {
                desde: deHoraCuba(lunes.getUTCFullYear(), lunes.getUTCMonth() + 1, lunes.getUTCDate(), 0, 0),
                hasta: deHoraCuba(sig.getUTCFullYear(), sig.getUTCMonth() + 1, sig.getUTCDate(), 0, 0)
            };
        },
    };
})();
