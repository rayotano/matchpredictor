/* ============================================================
   FOTOS DE PERFIL — compartido por todas las páginas
   ------------------------------------------------------------
   Cada usuario puede poner su foto desde Perfil. La foto se
   recorta en cuadrado, se reduce (160 px, unos 5-10 KB) y se guarda
   como texto en la tabla `perfiles` de Supabase (ver
   supabase_perfiles.sql), así que no hace falta ningún servicio extra.

   Para no gastar datos, cada dispositivo guarda las fotos en su
   caché (localStorage) y en cada consulta solo pregunta "¿qué fotos
   cambiaron?" (usuario + fecha); únicamente descarga las nuevas.

   Uso:
     <span data-avatar="Maikel"></span>   → se pinta sola (foto o inicial)
     MP_Avatares.pintar(elemento, 'Maikel')
     MP_Avatares.subir(usuario, archivo) / MP_Avatares.quitar(usuario)

   Se carga ANTES que nav.js y no necesita que Supabase esté listo:
   la conexión (`db`) solo se usa cuando se llama a sincronizar/subir/quitar.
   ============================================================ */
(function () {
    const CLAVE_CACHE = 'mp_fotos';
    const LADO = 160;                         // px del cuadrado guardado
    const MAX_ARCHIVO = 15 * 1024 * 1024;     // foto original máxima
    const MAX_FOTO = 90000;                   // caracteres máximos de la foto ya reducida
    // Solo se aceptan imágenes en data URL: lo que llegue de la base de datos se valida antes de pintarse
    const FORMATO_VALIDO = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

    const esFotoValida = s => typeof s === 'string' && s.length <= MAX_FOTO && FORMATO_VALIDO.test(s);
    const inicial = nombre => (String(nombre || '').trim().charAt(0) || '?').toUpperCase();

    function leerCache() {
        try {
            const c = JSON.parse(localStorage.getItem(CLAVE_CACHE) || '{}');
            const limpia = {};
            Object.keys(c || {}).forEach(u => { if (c[u] && esFotoValida(c[u].foto)) limpia[u] = c[u]; });
            return limpia;
        } catch (e) { return {}; }
    }

    let cache = leerCache();           // { usuario: { v: fecha, foto: 'data:image/…' } }
    let sincronizando = null;
    let ultimaSincronizacion = 0;

    function guardarCache() {
        try { localStorage.setItem(CLAVE_CACHE, JSON.stringify(cache)); } catch (e) { /* sin espacio: se vuelve a pedir */ }
    }

    const foto = usuario => (cache[usuario] ? cache[usuario].foto : null);

    // Pone la foto del usuario en el elemento (o su inicial si no tiene foto)
    function pintar(el, usuario) {
        if (!el) return;
        if (usuario != null) el.dataset.avatar = usuario;
        const nombre = el.dataset.avatar || '';
        const f = foto(nombre);
        if (f) {
            el.style.backgroundImage = 'url("' + f + '")';
            el.style.backgroundSize = 'cover';
            el.style.backgroundPosition = 'center';
            el.style.backgroundRepeat = 'no-repeat';
            el.textContent = '';
            el.classList.add('avatar--foto');
        } else {
            el.style.backgroundImage = '';
            el.style.backgroundSize = '';
            el.style.backgroundPosition = '';
            el.style.backgroundRepeat = '';
            el.textContent = inicial(nombre);
            el.classList.remove('avatar--foto');
        }
    }

    function pintarTodos(raiz) {
        (raiz || document).querySelectorAll('[data-avatar]').forEach(el => pintar(el));
    }

    function avisarCambio() {
        document.dispatchEvent(new CustomEvent('mp-avatares'));
    }

    // Pide a Supabase qué fotos hay y descarga solo las que cambiaron. Nunca lanza errores.
    function sincronizar() {
        if (sincronizando) return sincronizando;
        if (typeof db === 'undefined') return Promise.resolve(false);

        sincronizando = (async () => {
            try {
                const { data: lista, error } = await db.from('perfiles').select('usuario, actualizado');
                if (error) throw error;

                const nueva = {};
                const pedir = [];
                (lista || []).forEach(r => {
                    const c = cache[r.usuario];
                    if (c && String(c.v) === String(r.actualizado)) nueva[r.usuario] = c;
                    else pedir.push(r.usuario);
                });

                if (pedir.length) {
                    const { data: fotos, error: error2 } = await db
                        .from('perfiles').select('usuario, foto, actualizado').in('usuario', pedir);
                    if (error2) throw error2;
                    (fotos || []).forEach(r => {
                        if (esFotoValida(r.foto)) nueva[r.usuario] = { v: r.actualizado, foto: r.foto };
                    });
                }

                const firma = o => JSON.stringify(Object.keys(o).sort().map(u => [u, String(o[u].v)]));
                const cambio = firma(nueva) !== firma(cache);
                cache = nueva;
                if (cambio) { guardarCache(); avisarCambio(); }
                ultimaSincronizacion = Date.now();
                return true;
            } catch (err) {
                // Sin conexión o sin la tabla `perfiles`: se siguen usando las fotos guardadas en el dispositivo
                console.warn('Fotos de perfil no disponibles:', (err && (err.message || err.code)) || err);
                return false;
            } finally {
                sincronizando = null;
            }
        })();
        return sincronizando;
    }

    // Recorta al centro en cuadrado y reduce a LADO × LADO
    function reducir(archivo) {
        return new Promise((resolve, reject) => {
            if (!archivo || !/^image\//.test(archivo.type)) { reject(new Error('Elige un archivo de imagen.')); return; }
            if (archivo.size > MAX_ARCHIVO) { reject(new Error('La imagen pesa demasiado (máximo 15 MB).')); return; }

            const url = URL.createObjectURL(archivo);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                const w = img.naturalWidth, h = img.naturalHeight;
                if (!w || !h) { reject(new Error('No se pudo leer la imagen.')); return; }

                const lado = Math.min(w, h);
                const lienzo = document.createElement('canvas');
                lienzo.width = lienzo.height = LADO;
                const ctx = lienzo.getContext('2d');
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, (w - lado) / 2, (h - lado) / 2, lado, lado, 0, 0, LADO, LADO);

                let salida = lienzo.toDataURL('image/webp', 0.82);
                if (!salida.startsWith('data:image/webp')) salida = lienzo.toDataURL('image/jpeg', 0.82);   // navegadores sin WebP
                if (!esFotoValida(salida)) { reject(new Error('No se pudo procesar la imagen.')); return; }
                resolve(salida);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('No se pudo leer la imagen. Prueba con una foto JPG o PNG.'));
            };
            img.src = url;
        });
    }

    async function subir(usuario, archivo) {
        const dataUrl = await reducir(archivo);
        const v = Date.now();
        const { error } = await db.from('perfiles').upsert({ usuario, foto: dataUrl, actualizado: v }, { onConflict: 'usuario' });
        if (error) throw error;
        cache[usuario] = { v, foto: dataUrl };
        guardarCache();
        avisarCambio();
    }

    async function quitar(usuario) {
        const { error } = await db.from('perfiles').delete().eq('usuario', usuario);
        if (error) throw error;
        delete cache[usuario];
        guardarCache();
        avisarCambio();
    }

    // Texto en español para mostrar si algo falla
    function mensajeDeError(err) {
        const texto = String((err && (err.message || err.code)) || err || '');
        if ((err && err.code === '42P01') || /perfiles|does not exist|permission denied|schema cache/i.test(texto)) {
            return 'Falta preparar las fotos en Supabase: ejecuta el archivo supabase_perfiles.sql una sola vez.';
        }
        return texto || 'No se pudo guardar la foto.';
    }

    window.MP_Avatares = { foto, pintar, pintarTodos, sincronizar, subir, quitar, mensajeDeError };

    document.addEventListener('mp-avatares', () => pintarTodos());
    // Si la foto cambia en otra pestaña del mismo dispositivo
    window.addEventListener('storage', e => {
        if (e.key === CLAVE_CACHE) { cache = leerCache(); pintarTodos(); }
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && Date.now() - ultimaSincronizacion > 15000) sincronizar();
    });
    document.addEventListener('DOMContentLoaded', () => { pintarTodos(); sincronizar(); });
})();
