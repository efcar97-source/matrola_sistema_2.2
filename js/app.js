/* =====================================================================
   app.js: núcleo común de la aplicación
   - Un solo cliente de Supabase (la sesión se comparte entre páginas)
   - Guardia de sesión y bloqueo de usuarios inactivos
   - Permisos de Config_Lectura cargados UNA vez y guardados en caché
   - Encabezado común con menú de módulos y botón Salir
   Se carga después de la librería de Supabase y de Bootstrap.
   ===================================================================== */
(function () {
    'use strict';

    const SUPABASE_URL = 'https://dolbhhrowpaksvqmwokk.supabase.co';
    const SUPABASE_KEY = 'sb_publishable_5-ZXe7byllhYjiq4QNjZsQ_3MJAftKA';
    const PAGINA_LOGIN = 'index.html';
    const CLAVE_CACHE = 'app_cache_v1';
    const VIGENCIA_CACHE_MS = 10 * 60 * 1000;   // pasado este tiempo, los permisos se vuelven a consultar

    const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true }
    });

    // Módulos del menú superior. La clave es el nombre de la vista sin acentos ni espacios.
    const MODULOS = {
        ventas:        { nombre: 'Ventas',        archivo: 'ventas.html',        icono: 'bi-cart-check' },
        panelpedidos:  { nombre: 'Panel pedidos', archivo: 'panelpedidos.html',  icono: 'bi-clipboard-data' },
        pagos:         { nombre: 'Pagos',         archivo: 'pagos.html',         icono: 'bi-cash-coin' },
        clientes:      { nombre: 'Clientes',      archivo: 'clientes.html',      icono: 'bi-people' },
        articulos:     { nombre: 'Artículos',     archivo: 'articulos.html',     icono: 'bi-box-seam' },
        precios:       { nombre: 'Precios',       archivo: 'precios.html',       icono: 'bi-tags' },
        usuarios:      { nombre: 'Usuarios',      archivo: 'usuarios.html',      icono: 'bi-person-gear' },
        configuracion: { nombre: 'Configuración', archivo: 'configuracion.html', icono: 'bi-gear' },
        ov:            { nombre: 'OV',             archivo: 'ov.html',            icono: 'bi-file-earmark-text' },
        historialpagos:{ nombre: 'Historial pagos', archivo: 'historialpagos.html', icono: 'bi-receipt' }
    };

    /* ---------- Utilidades ---------- */

    const normalizar = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

    function esc(v) {
        const d = document.createElement('div');
        d.textContent = v ?? '';
        return d.innerHTML;
    }

    // Fecha de hoy en hora local (toISOString usa UTC y de noche adelanta un día)
    function fechaLocal() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    const enLogin = () => /(^|\/)(index\.html)?$/.test(location.pathname);
    const irALogin = motivo => location.replace(PAGINA_LOGIN + (motivo ? '?motivo=' + motivo : ''));

    /* ---------- Caché de perfil y permisos ---------- */

    let memoria = null;   // evita releer sessionStorage dentro de la misma página

    function leerCache(uid) {
        try {
            const c = JSON.parse(sessionStorage.getItem(CLAVE_CACHE) || 'null');
            if (c && c.uid === uid && Date.now() - c.ts < VIGENCIA_CACHE_MS) return c;
        } catch (e) { /* caché dañada: se ignora */ }
        return null;
    }

    function limpiarCache() {
        memoria = null;
        try { sessionStorage.removeItem(CLAVE_CACHE); } catch (e) { /* sin acceso al almacenamiento */ }
    }

    // Perfil y permisos en paralelo (antes eran 3 consultas seguidas en cada pantalla)
    async function cargarDatos(user, forzar) {
        if (!forzar) {
            if (memoria && memoria.uid === user.id && Date.now() - memoria.ts < VIGENCIA_CACHE_MS) return memoria;
            const c = leerCache(user.id);
            if (c) return (memoria = c);
        }
        const [rPerfil, rPermisos] = await Promise.all([
            sb.from('usuarios').select('ID_Usuario, Nombre, Estatus, vistas').eq('auth_user_id', user.id).maybeSingle(),
            sb.from('Config_Lectura')
              .select('tabla, permiso_lectura, permiso_escritura, alcance_escritura, cedis')
              .eq('id_usuario', user.id)
        ]);
        if (rPerfil.error || rPermisos.error) throw new Error((rPerfil.error || rPermisos.error).message);

        const permisos = {};
        (rPermisos.data || []).forEach(f => { permisos[f.tabla] = f; });
        memoria = { uid: user.id, ts: Date.now(), perfil: rPerfil.data || null, permisos };
        try { sessionStorage.setItem(CLAVE_CACHE, JSON.stringify(memoria)); } catch (e) { /* sin almacenamiento */ }
        return memoria;
    }

    /* ---------- Permisos ---------- */

    const ALTA = ['ADDS_ONLY', 'ADDS_AND_UPDATES', 'ALL_CHANGES'];
    const EDICION = ['UPDATE', 'ADDS_AND_UPDATES', 'ALL_CHANGES'];

    function armarPermiso(fila) {
        const lectura = (fila && fila.permiso_lectura) || 'Ninguno';
        const escritura = (fila && fila.permiso_escritura) || 'READ_ONLY';
        return {
            existe: !!fila, lectura, escritura,
            alcance: (fila && fila.alcance_escritura) || 'Cargados',
            cedis: (fila && fila.cedis) || '',
            puedeLeer: !!fila && lectura !== 'Ninguno',
            puedeAgregar: ALTA.includes(escritura),
            puedeEditar: EDICION.includes(escritura),
            puedeBorrar: escritura === 'ALL_CHANGES'
        };
    }

    /* ---------- Sesión ---------- */

    async function requerirSesion() {
        const { data: { session } } = await sb.auth.getSession();   // lectura local, sin viaje a la red
        if (!session) { irALogin(); return null; }
        return session.user;
    }

    async function salir() {
        limpiarCache();
        await sb.auth.signOut();
        irALogin();
    }

    // Si se cierra la sesión en otra pestaña, esta también sale
    sb.auth.onAuthStateChange(evento => {
        if (evento === 'SIGNED_OUT') {
            limpiarCache();
            if (!enLogin()) irALogin();
        }
    });

    /* ---------- Encabezado común ---------- */

    function montarEncabezado(datos, titulo) {
        if (document.getElementById('app-nav')) return;

        const actual = location.pathname.split('/').pop();
        const items = String(datos.perfil.vistas || '').split(',')
            .map(v => normalizar(v).replace(/\s+/g, ''))
            .filter(k => MODULOS[k])
            .map(k => {
                const m = MODULOS[k];
                return `<li><a class="dropdown-item ${m.archivo === actual ? 'active' : ''}" href="${m.archivo}">` +
                       `<i class="bi ${m.icono} me-2"></i>${esc(m.nombre)}</a></li>`;
            }).join('');

        const nav = document.createElement('nav');
        nav.id = 'app-nav';
        nav.className = 'navbar bg-white shadow-sm px-3 px-md-4 app-nav';
        nav.innerHTML = `
            <a class="navbar-brand fw-bold mb-0" href="${PAGINA_LOGIN}">
                <i class="bi bi-grid-1x2-fill text-primary me-2"></i>Mi App
            </a>
            <div class="dropdown me-auto">
                <button class="btn btn-outline-secondary btn-sm dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false">
                    <i class="bi bi-list me-1"></i>${esc(titulo || 'Módulos')}
                </button>
                <ul class="dropdown-menu shadow-sm">
                    <li><a class="dropdown-item" href="${PAGINA_LOGIN}"><i class="bi bi-house me-2"></i>Menú principal</a></li>
                    <li><hr class="dropdown-divider"></li>${items}
                </ul>
            </div>
            <div class="d-flex align-items-center gap-3">
                <span class="text-muted small d-none d-sm-inline">
                    <i class="bi bi-person-circle me-1"></i>${esc(datos.perfil.Nombre || datos.perfil.ID_Usuario || '')}
                </span>
                <button type="button" id="app-salir" class="btn btn-outline-danger btn-sm">
                    <i class="bi bi-box-arrow-right me-1"></i>Salir
                </button>
            </div>`;
        document.body.insertAdjacentElement('afterbegin', nav);
        nav.querySelector('#app-salir').addEventListener('click', salir);
    }

    /* ---------- Punto de entrada de cada página ---------- */

    // Devuelve { user, perfil, permiso } o null si ya se redirigió al login.
    //   tabla  -> tabla de Config_Lectura que gobierna la página (opcional)
    //   forzar -> vuelve a consultar permisos aunque haya caché
    async function iniciarPagina(opciones) {
        const o = opciones || {};
        const user = await requerirSesion();
        if (!user) return null;

        const datos = await cargarDatos(user, !!o.forzar);
        if (!datos.perfil || normalizar(datos.perfil.Estatus) !== 'activo') {
            limpiarCache();
            await sb.auth.signOut();
            irALogin('inactivo');
            return null;
        }
        montarEncabezado(datos, o.titulo);
        return {
            user,
            perfil: datos.perfil,
            permiso: o.tabla ? armarPermiso(datos.permisos[o.tabla]) : null
        };
    }

    /* ---------- Avisos breves ---------- */

    function avisar(texto, tipo) {
        if (!window.bootstrap) { alert(texto); return; }
        let cont = document.getElementById('app-toasts');
        if (!cont) {
            cont = document.createElement('div');
            cont.id = 'app-toasts';
            cont.className = 'toast-container position-fixed bottom-0 end-0 p-3';
            document.body.appendChild(cont);
        }
        const el = document.createElement('div');
        el.className = `toast align-items-center border-0 text-bg-${tipo || 'success'}`;
        el.setAttribute('role', 'status');
        el.innerHTML = '<div class="d-flex"><div class="toast-body"></div>' +
            '<button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Cerrar"></button></div>';
        el.querySelector('.toast-body').textContent = texto;
        cont.appendChild(el);
        el.addEventListener('hidden.bs.toast', () => el.remove());
        new bootstrap.Toast(el, { delay: 4000 }).show();
    }

    window.App = { sb, MODULOS, esc, normalizar, fechaLocal, iniciarPagina, salir, avisar, limpiarCache };
})();