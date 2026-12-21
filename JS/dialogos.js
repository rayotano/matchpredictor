/* ============================================================
   DIÁLOGOS PROPIOS — reemplazan alert(), confirm() y prompt()
   ------------------------------------------------------------
   Las ventanas nativas del navegador se ven distintas en cada
   dispositivo, no se pueden estilizar y en la app instalada (PWA)
   parecen un error. Estas usan el mismo diseño que el resto de la app
   y son accesibles (foco, Escape, Tab y lectores de pantalla los
   gestiona modales.js).

   Todas devuelven una promesa:
     MP_Dialogos.confirmar({ titulo, mensaje, aceptar, cancelar, peligro })  → true | false
     MP_Dialogos.elegir({ titulo, mensaje, opciones: [{ texto, valor, peligro }] }) → valor | null
     MP_Dialogos.formulario({ titulo, mensaje, aceptar, campos: [...], validar })    → { id: valor } | null
     MP_Dialogos.informar(titulo, mensaje)                                           → (espera a que lo cierren)
     MP_Dialogos.avisar(texto, esError)                                              → aviso breve, no bloquea

   Se carga después de modales.js.
   ============================================================ */
(function () {
    let contador = 0;

    function el(etiqueta, clase, texto) {
        const e = document.createElement(etiqueta);
        if (clase) e.className = clase;
        if (texto != null) e.textContent = texto;
        return e;
    }

    // Construye la ventana, la muestra y devuelve { overlay, caja, cerrar(valor) → promesa resuelta }
    function abrir({ titulo, mensaje, cerrarFuera }, rellenar) {
        return new Promise(resolve => {
            const id = 'mp-dialogo-' + (++contador);
            const overlay = el('div', 'modal-overlay modal-overlay--dialogo');
            overlay.id = id;
            if (cerrarFuera) overlay.setAttribute('data-cerrar-fuera', '');

            const caja = el('div', 'modal-box modal-box--sm modal-box--dialogo');
            const h = el('h3', 'modal-title', titulo || '');
            h.id = id + '-titulo';
            caja.appendChild(h);
            if (mensaje) {
                // Los saltos de línea del mensaje se respetan; el texto nunca se interpreta como HTML
                String(mensaje).split('\n\n').forEach(parrafo => caja.appendChild(el('p', 'modal-subtitle dialogo-texto', parrafo)));
            }

            let cerrado = false;
            const cerrar = valor => {
                if (cerrado) return;
                cerrado = true;
                overlay.classList.remove('show');
                // Se espera un instante para que modales.js devuelva el foco antes de quitar la ventana
                setTimeout(() => overlay.remove(), 60);
                resolve(valor);
            };

            rellenar(caja, cerrar, overlay);

            overlay.appendChild(caja);
            document.body.appendChild(overlay);
            if (window.MP_Modales && window.MP_Modales.registrar) window.MP_Modales.registrar(overlay);
            // Un fotograma después, para que la animación de entrada se vea
            requestAnimationFrame(() => overlay.classList.add('show'));
        });
    }

    function botonCancelar(texto, cerrar, valor) {
        const b = el('button', 'btn-secondary', texto);
        b.type = 'button';
        b.addEventListener('click', () => cerrar(valor));
        return b;
    }

    function confirmar({ titulo, mensaje, aceptar = 'Aceptar', cancelar = 'Cancelar', peligro = false } = {}) {
        return abrir({ titulo, mensaje, cerrarFuera: true }, (caja, cerrar) => {
            const fila = el('div', 'modal-actions-row');
            const ok = el('button', peligro ? 'btn-peligro' : 'btn-gold', aceptar);
            ok.type = 'button';
            ok.addEventListener('click', () => cerrar(true));
            // "Cancelar" va primero: es lo que recibe el foco, así Enter nunca borra nada por accidente
            fila.append(botonCancelar(cancelar, cerrar, false), ok);
            caja.appendChild(fila);
        });
    }

    // Varias salidas: la primera opción "Cancelar" cierra con null; el resto devuelven su valor
    function elegir({ titulo, mensaje, opciones = [], cancelar = 'Cancelar' } = {}) {
        return abrir({ titulo, mensaje, cerrarFuera: true }, (caja, cerrar) => {
            const fila = el('div', 'dialogo-opciones');
            fila.appendChild(botonCancelar(cancelar, cerrar, null));
            opciones.forEach(op => {
                const b = el('button', op.peligro ? 'btn-peligro' : 'btn-gold', op.texto);
                b.type = 'button';
                b.addEventListener('click', () => cerrar(op.valor));
                fila.appendChild(b);
            });
            caja.appendChild(fila);
        });
    }

    function informar(titulo, mensaje, boton = 'Entendido') {
        return abrir({ titulo, mensaje, cerrarFuera: true }, (caja, cerrar) => {
            const fila = el('div', 'modal-actions-row');
            const ok = el('button', 'btn-gold', boton);
            ok.type = 'button';
            ok.addEventListener('click', () => cerrar(true));
            fila.appendChild(ok);
            caja.appendChild(fila);
            // Esc también lo cierra: modales.js busca un botón ".btn-secondary" o [data-cerrar]
            ok.setAttribute('data-cerrar', '');
        });
    }

    // campos: [{ id, etiqueta, tipo: 'text'|'password'|'number', valor, placeholder, autocomplete, maxlength, min, max }]
    // validar(valores) → texto de error o '' / null si todo está bien
    function formulario({ titulo, mensaje, aceptar = 'Guardar', cancelar = 'Cancelar', campos = [], validar } = {}) {
        return abrir({ titulo, mensaje, cerrarFuera: false }, (caja, cerrar) => {
            const form = el('form', 'dialogo-form');
            form.noValidate = true;
            const entradas = {};

            campos.forEach((c, i) => {
                const grupo = el('div', 'dialogo-campo');
                const etiqueta = el('label', 'pm-label', c.etiqueta || '');
                const idCampo = 'mp-campo-' + contador + '-' + i;
                etiqueta.htmlFor = idCampo;
                const input = document.createElement('input');
                input.id = idCampo;
                input.className = 'admin-modal-input';
                input.type = c.tipo || 'text';
                if (c.valor != null) input.value = c.valor;
                if (c.placeholder) input.placeholder = c.placeholder;
                input.autocomplete = c.autocomplete || 'off';
                if (c.maxlength) input.maxLength = c.maxlength;
                if (c.min != null) input.min = c.min;
                if (c.max != null) input.max = c.max;
                if (c.tipo === 'number') input.inputMode = 'numeric';
                if (c.tipo !== 'password') { input.autocapitalize = 'off'; input.spellcheck = false; }
                entradas[c.id] = input;
                grupo.append(etiqueta, input);
                form.appendChild(grupo);
            });

            const error = el('p', 'admin-error-text dialogo-error');
            error.setAttribute('role', 'alert');
            form.appendChild(error);

            const fila = el('div', 'modal-actions-row');
            const ok = el('button', 'btn-gold', aceptar);
            ok.type = 'submit';
            fila.append(botonCancelar(cancelar, cerrar, null), ok);
            form.appendChild(fila);

            form.addEventListener('submit', e => {
                e.preventDefault();
                const valores = {};
                Object.keys(entradas).forEach(k => { valores[k] = entradas[k].value; });
                const problema = validar ? validar(valores) : '';
                if (problema) {
                    error.textContent = problema;
                    error.classList.add('show');
                    const primero = campos.find(c => c.id === (typeof problema === 'object' ? problema.campo : null));
                    (primero ? entradas[primero.id] : Object.values(entradas)[0]).focus();
                    return;
                }
                cerrar(valores);
            });
            caja.appendChild(form);
        });
    }

    /* ---------- Aviso breve (no bloquea) ---------- */
    let aviso = null, temporizador = null;
    function avisar(texto, esError) {
        if (!aviso) {
            aviso = el('div', 'mp-aviso');
            aviso.setAttribute('role', 'status');
            aviso.setAttribute('aria-live', 'polite');
            document.body.appendChild(aviso);
        }
        clearTimeout(temporizador);
        aviso.textContent = texto;
        aviso.classList.toggle('mp-aviso--error', !!esError);
        // Reinicia la animación si ya estaba visible
        aviso.classList.remove('show');
        void aviso.offsetWidth;
        aviso.classList.add('show');
        temporizador = setTimeout(() => aviso.classList.remove('show'), esError ? 5000 : 3500);
    }

    window.MP_Dialogos = { confirmar, elegir, formulario, informar, avisar };
})();
