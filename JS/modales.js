/* ============================================================
   MODALES — accesibilidad y comportamiento común
   ------------------------------------------------------------
   Sirve a todas las ventanas ".modal-overlay" sin tocar su código:
     · role="dialog" y aria-modal (los lectores de pantalla las anuncian)
     · al abrirse, el foco pasa a la ventana; al cerrarse, vuelve al botón que la abrió
     · Tab queda dentro de la ventana mientras está abierta
     · Escape la cierra (pulsando su botón "Cancelar" / "Cerrar", así corre su propia limpieza)
     · tocar fuera la cierra SOLO si el overlay lleva data-cerrar-fuera (las que tienen formularios no)
     · la página de atrás no se desplaza mientras hay una ventana abierta
   Se carga después de sesion.js y funciona sola.
   ============================================================ */
(function () {
    const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const origen = new WeakMap();   // overlay -> elemento que tenía el foco antes de abrirse

    const abiertas = () => Array.from(document.querySelectorAll('.modal-overlay.show'));
    const visible = el => el.offsetParent !== null || getComputedStyle(el).position === 'fixed';

    function preparar(overlay) {
        const caja = overlay.querySelector('.modal-box');
        if (!caja || caja.dataset.a11y) return;
        caja.dataset.a11y = '1';
        caja.setAttribute('role', 'dialog');
        caja.setAttribute('aria-modal', 'true');
        const titulo = caja.querySelector('h3');
        if (titulo) {
            if (!titulo.id) titulo.id = (overlay.id || 'modal') + '-titulo-a11y';
            caja.setAttribute('aria-labelledby', titulo.id);
        }
        caja.setAttribute('tabindex', '-1');
    }

    function alAbrir(overlay) {
        preparar(overlay);
        origen.set(overlay, document.activeElement);
        document.body.classList.add('modal-abierto');
        const caja = overlay.querySelector('.modal-box');
        if (!caja) return;
        // Se espera un instante: algunos modales rellenan sus campos justo después de abrirse
        setTimeout(() => {
            if (!overlay.classList.contains('show')) return;
            const primero = Array.from(caja.querySelectorAll(FOCUSABLE)).find(visible);
            (primero || caja).focus({ preventScroll: true });
        }, 30);
    }

    function alCerrar(overlay) {
        if (!abiertas().length) document.body.classList.remove('modal-abierto');
        const volver = origen.get(overlay);
        origen.delete(overlay);
        if (volver && document.contains(volver) && typeof volver.focus === 'function') {
            try { volver.focus({ preventScroll: true }); } catch (e) { /* ignorar */ }
        }
    }

    function vigilar(overlay) {
        let estabaAbierta = overlay.classList.contains('show');
        new MutationObserver(() => {
            const abierta = overlay.classList.contains('show');
            if (abierta === estabaAbierta) return;
            estabaAbierta = abierta;
            if (abierta) alAbrir(overlay); else alCerrar(overlay);
        }).observe(overlay, { attributes: true, attributeFilter: ['class'] });
    }

    function botonCancelar(overlay) {
        return overlay.querySelector('.btn-secondary, [data-cerrar]');
    }

    function iniciar() {
        document.querySelectorAll('.modal-overlay').forEach(o => { preparar(o); vigilar(o); });
        if (abiertas().length) document.body.classList.add('modal-abierto');
    }

    document.addEventListener('keydown', e => {
        const lista = abiertas();
        if (!lista.length) return;
        const overlay = lista[lista.length - 1];

        if (e.key === 'Escape') {
            const cancelar = botonCancelar(overlay);
            if (cancelar) { e.preventDefault(); cancelar.click(); }
            return;
        }
        if (e.key !== 'Tab') return;
        const caja = overlay.querySelector('.modal-box');
        if (!caja) return;
        const items = Array.from(caja.querySelectorAll(FOCUSABLE)).filter(visible);
        if (!items.length) { e.preventDefault(); caja.focus(); return; }
        const primero = items[0], ultimo = items[items.length - 1];
        if (!caja.contains(document.activeElement)) { e.preventDefault(); primero.focus(); }
        else if (e.shiftKey && (document.activeElement === primero || document.activeElement === caja)) { e.preventDefault(); ultimo.focus(); }
        else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
    });

    // Tocar el fondo oscuro (no la ventana) cierra las ventanas que lo permiten
    document.addEventListener('mousedown', e => {
        const overlay = e.target;
        if (!overlay.classList || !overlay.classList.contains('modal-overlay') || !overlay.classList.contains('show')) return;
        if (!overlay.hasAttribute('data-cerrar-fuera')) return;
        const cancelar = botonCancelar(overlay);
        if (cancelar) cancelar.click();
    });

    // Para ventanas creadas después de cargar la página (ver dialogos.js)
    window.MP_Modales = {
        registrar(overlay) { preparar(overlay); vigilar(overlay); }
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
    else iniciar();
})();
