/* ============================================================
   Registro del service worker + aviso de "versión nueva"
   ------------------------------------------------------------
   Cuando hay archivos nuevos se descargan en segundo plano y aparece un
   aviso. Al pulsar "Actualizar" se activa la versión nueva y la página
   se recarga una vez. Así nadie se queda con una versión vieja sin saberlo,
   y nadie pierde lo que está haciendo porque la app cambió sola.
   ============================================================ */
(function () {
    if (!('serviceWorker' in navigator)) return;

    let actualizando = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (actualizando) window.location.reload();   // solo si la persona pulsó "Actualizar"
    });

    function mostrarAviso(worker) {
        if (document.getElementById('aviso-actualizacion')) return;
        const caja = document.createElement('div');
        caja.id = 'aviso-actualizacion';
        caja.className = 'aviso-actualizacion';
        caja.setAttribute('role', 'status');

        const texto = document.createElement('span');
        texto.className = 'aviso-actualizacion__texto';
        texto.textContent = 'Hay una versión nueva de la app.';

        const actualizar = document.createElement('button');
        actualizar.type = 'button';
        actualizar.id = 'btn-actualizar-app';
        actualizar.className = 'aviso-actualizacion__btn';
        actualizar.textContent = 'Actualizar';
        actualizar.addEventListener('click', () => {
            actualizando = true;
            actualizar.disabled = true;
            actualizar.textContent = 'Actualizando...';
            worker.postMessage({ tipo: 'SKIP_WAITING' });
            setTimeout(() => window.location.reload(), 4000);   // por si el cambio de versión no avisa
        });

        const despues = document.createElement('button');
        despues.type = 'button';
        despues.className = 'aviso-actualizacion__cerrar';
        despues.setAttribute('aria-label', 'Recordármelo después');
        despues.textContent = 'Después';
        despues.addEventListener('click', () => caja.remove());

        caja.append(texto, actualizar, despues);
        document.body.appendChild(caja);
    }

    navigator.serviceWorker.register('./service-worker.js').then(reg => {
        // Ya había una versión esperando (se descargó en otra visita)
        if (reg.waiting && navigator.serviceWorker.controller) mostrarAviso(reg.waiting);

        reg.addEventListener('updatefound', () => {
            const nuevo = reg.installing;
            if (!nuevo) return;
            nuevo.addEventListener('statechange', () => {
                if (nuevo.state === 'installed' && navigator.serviceWorker.controller) mostrarAviso(nuevo);
            });
        });

        // Buscar versiones nuevas al volver a la app y cada hora
        const buscar = () => reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => { if (!document.hidden) buscar(); });
        setInterval(buscar, 60 * 60 * 1000);
    }).catch(() => { /* sin service worker la app funciona igual, solo que sin modo sin conexión */ });
})();
