/* ============================================================
   NAVEGACIÓN — compartida por partidos.html, tabla.html y perfil.html
   ------------------------------------------------------------
   Cada página solo tiene un <header id="site-nav-mount"></header>;
   aquí se construyen DOS barras:

     · Barra superior: logo con el nombre de la app, el usuario
       (avatar o foto + nombre, lleva a Perfil) y "Cerrar sesión".
     · Barra inferior: las páginas (Partidos, Tabla, Perfil) como
       pestañas con icono. En móvil ocupa todo el ancho; en pantallas
       grandes es una píldora centrada.

   Para agregar una página a la barra inferior, suma un objeto a PAGINAS.
   Se carga después de sesion.js y avatares.js.
   ============================================================ */
(function () {
    const mount = document.getElementById('site-nav-mount');
    if (!mount) return;

    const PAGINAS = [
        { href: 'partidos.html', texto: 'Partidos', icono: 'partidos' },
        { href: 'tabla.html',    texto: 'Tabla',    icono: 'tabla' },
        { href: 'perfil.html',   texto: 'Perfil',   icono: 'perfil' },
    ];

    // Iconos de línea (estilo Feather), heredan el color del texto
    const svg = (contenido) =>
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + contenido + '</svg>';

    const ICONOS = {
        partidos: svg('<rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'),
        tabla:    svg('<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>'),
        perfil:   svg('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
        salir:    svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>'),
    };

    let usuario = '';
    try { usuario = localStorage.getItem('fw_usuario_activo') || ''; } catch (e) { /* ignorar */ }
    const paginaActual = (location.pathname.split('/').pop() || 'index.html').toLowerCase();

    /* ---------- Barra superior ---------- */
    const header = document.createElement('header');
    header.className = 'site-nav';
    header.innerHTML = `
        <div class="site-nav__inner">
            <a class="site-nav__brand" href="partidos.html" aria-label="Match Predictor, ir a Partidos">
                <img class="site-nav__logo" src="Imagenes/Logo Principal.png" alt="" width="38" height="38">
                <span class="site-nav__name">Match<span>Predictor</span></span>
            </a>

            <a class="site-nav__user" id="site-nav-user" href="perfil.html">
                <span class="site-nav__avatar" id="site-nav-avatar" aria-hidden="true"></span>
                <span class="site-nav__username" id="site-nav-username"></span>
            </a>

            <button class="site-nav__logout" id="site-nav-logout" type="button" aria-label="Cerrar sesión" title="Cerrar sesión">
                ${ICONOS.salir}<span>Cerrar sesión</span>
            </button>
        </div>`;
    mount.replaceWith(header);

    // El nombre se escribe como texto (nunca como HTML)
    const nombre = usuario || 'Invitado';
    document.getElementById('site-nav-username').textContent = nombre;
    const enlaceUsuario = document.getElementById('site-nav-user');
    enlaceUsuario.title = 'Mi perfil';
    enlaceUsuario.setAttribute('aria-label', 'Mi perfil: ' + nombre);

    // Foto de perfil si la tiene; si no, su inicial
    const avatar = document.getElementById('site-nav-avatar');
    if (window.MP_Avatares) window.MP_Avatares.pintar(avatar, usuario);
    else avatar.textContent = (usuario.trim().charAt(0) || '?').toUpperCase();

    document.getElementById('site-nav-logout').addEventListener('click', () => window.MP_cerrarSesion());

    // Sombra más marcada cuando la página se desplaza
    const alDesplazar = () => header.classList.toggle('is-scrolled', window.scrollY > 4);
    window.addEventListener('scroll', alDesplazar, { passive: true });
    alDesplazar();

    /* ---------- Barra inferior ---------- */
    function construirBarraInferior() {
        const barra = document.createElement('nav');
        barra.className = 'bottom-nav';
        barra.setAttribute('aria-label', 'Principal');
        barra.innerHTML = '<ul class="bottom-nav__list">' + PAGINAS.map(p => `
            <li>
                <a class="bottom-nav__link" href="${p.href}"${p.href === paginaActual ? ' aria-current="page"' : ''}>
                    <span class="bottom-nav__icon">${ICONOS[p.icono]}</span>
                    <span class="bottom-nav__label">${p.texto}</span>
                </a>
            </li>`).join('') + '</ul>';

        // Tocar la pestaña de la página en la que ya estás sube al inicio en lugar de recargar
        barra.addEventListener('click', e => {
            const enlace = e.target.closest('a[aria-current="page"]');
            if (!enlace) return;
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });

        document.body.appendChild(barra);
        document.body.classList.add('con-barra-inferior');
    }

    // Va al final del <body> para que el orden del teclado empiece por el contenido
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', construirBarraInferior);
    else construirBarraInferior();
})();
