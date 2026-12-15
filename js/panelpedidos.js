/* =====================================================================
   Panel pedidos
   Muestra el detalle de ventas agrupado por pedido (cargas) para las
   áreas administrativa y de logística.
   Las acciones de cada pedido viven en acciones_especiales.js
   ===================================================================== */

const sb = window.supabase.createClient(
    'https://dolbhhrowpaksvqmwokk.supabase.co',
    'sb_publishable_5-ZXe7byllhYjiq4QNjZsQ_3MJAftKA',
    { auth: { persistSession: true, autoRefreshToken: true } }
);

const PERMISOS_ACTUALIZAR = ['UPDATE', 'ADDS_AND_UPDATES', 'ALL_CHANGES'];
// Cualquier lectura distinta de 'Ninguno'; qué pedidos ve lo decide la base de datos (políticas de ventas)
const PERMISOS_LECTURA = ['Todos', 'Cargados', 'Cedis', 'Direccionado'];

// La clave va sin acentos y en minúsculas (se compara con el estatus normalizado)
const COLOR_ESTATUS = {
    'creando': 'warning',
    'en transito': 'info',
    'programado': 'primary',
    'entregado': 'success',
    'cancelado': 'danger'
};

let pedidos = [];                 // todos los pedidos cargados
let estatusSeleccionado = '';
const colapsados = new Set();     // uuid de pedidos con las partidas ocultas
let ctx = null;                   // contexto que reciben las acciones especiales

const $ = id => document.getElementById(id);

/* ---------- Utilidades ---------- */

function esc(v) {
    const d = document.createElement('div');
    d.textContent = v ?? '';
    return d.innerHTML;
}
function normalizar(v) {
    return String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}
const dinero = n => (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const numero = n => (Number(n) || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 });

function fechaHora(valor) {
    if (!valor) return '';
    const d = new Date(valor);
    return isNaN(d) ? String(valor) : d.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
}
// Las fechas "date" llegan como AAAA-MM-DD: se formatean sin convertir zona horaria
function fechaSolo(valor) {
    if (!valor) return '';
    const [y, m, d] = String(valor).split('-');
    return `${d}/${m}/${y}`;
}
const estatusDe = p => String(p.estatus ?? '').trim() || 'Sin estatus';

function mostrarEstado(texto, tipo = 'secondary') {
    const m = $('mensaje-estado');
    m.className = `alert alert-${tipo}`;
    m.textContent = texto;
}

const toastEl = $('toast-aviso');
const toast = bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 4000 });
function avisar(texto, tipo = 'success') {
    toastEl.className = `toast align-items-center border-0 text-bg-${tipo}`;
    $('toast-texto').textContent = texto;
    toast.show();
}

/* ---------- Arranque: sesión y permisos ---------- */

async function iniciar() {
    // Cada intento (carga inicial o botón Actualizar) empieza limpio y vuelve a verificar permisos
    ctx = null;
    $('mensaje-denegado').classList.add('d-none');
    $('contenedor-tabla').classList.add('d-none');
    $('mensaje-estado').classList.remove('d-none');
    mostrarEstado('Verificando permisos...');

    const { data: { user }, error: authError } = await sb.auth.getUser();
    if (authError || !user) {
        mostrarEstado('No has iniciado sesión. Vuelve al menú e inicia sesión.', 'warning');
        return;
    }

    const { data: permiso, error: permisoError } = await sb
        .from('Config_Lectura')
        .select('permiso_lectura, permiso_escritura, alcance_escritura')
        .eq('id_usuario', user.id)
        .eq('tabla', 'ventas')
        .maybeSingle();

    if (permisoError) {
        mostrarEstado('Error al verificar permisos: ' + permisoError.message, 'danger');
        return;
    }
    if (!permiso || !PERMISOS_LECTURA.includes(permiso.permiso_lectura)) {
        $('mensaje-estado').classList.add('d-none');
        $('mensaje-denegado').classList.remove('d-none');
        return;
    }

    ctx = {
        sb,
        userId: user.id,
        puedeActualizar: PERMISOS_ACTUALIZAR.includes(permiso.permiso_escritura || ''),
        alcanceEscritura: permiso.alcance_escritura || 'Cargados',
        recargar: cargarPedidos,
        avisar
    };

    await cargarPedidos();
}

/* ---------- Carga de datos ---------- */

async function cargarPedidos() {
    mostrarEstado('Cargando pedidos...');
    $('mensaje-estado').classList.remove('d-none');
    $('mensaje-denegado').classList.add('d-none');

    const { data, error } = await sb
        .from('ventas')
        .select(`
            uuid_ventas, id_pedido, fecha_y_hora, cedis, estatus, asesor,
            cliente, forma_de_pago, contrato, remision, ov, modalidad,
            fecha_programacion, viaje, orden, placas, chofer, ayudantes,
            detalle_de_ventas (
                id, id_articulo, descripcion_articulo, cantidad,
                factor_presentacion, pu, total_partida, ov_direccionados,
                presentaciones (presentacion)
            )
        `)
        .order('fecha_y_hora', { ascending: false })
        .order('id', { referencedTable: 'detalle_de_ventas', ascending: true });

    if (error) {
        mostrarEstado('Error al cargar los pedidos: ' + error.message, 'danger');
        return;
    }

    // Nombres de cliente desde la vista (visibles para quien ve el pedido)
    const { data: nombresVista } = await sb.from('ventas_complemento').select('uuid_ventas, nombre, nombre_asesor');
    const nombreCliente = new Map((nombresVista || []).map(x => [x.uuid_ventas, x.nombre]));
    const nombreAsesor = new Map((nombresVista || []).map(x => [x.uuid_ventas, x.nombre_asesor]));

    pedidos = (data || []).map(v => ({
        uuid: v.uuid_ventas,
        folio: v.id_pedido || 'S/N',
        fecha: v.fecha_y_hora,
        cliente: nombreCliente.get(v.uuid_ventas) || '',
        cedis: v.cedis || '',
        estatus: v.estatus,
        estatusOriginal: v.estatus,          // valor exacto de la base, para no pisar cambios ajenos
        asesor: v.asesor,
        asesorNombre: nombreAsesor.get(v.uuid_ventas) || '',
        numCliente: v.cliente,
        modalidad: v.modalidad,
        formaPago: v.forma_de_pago,
        contrato: v.contrato,
        remision: v.remision,
        ov: v.ov,
        programacion: {
            fecha: v.fecha_programacion,
            viaje: v.viaje,
            orden: v.orden,
            placas: v.placas,
            chofer: v.chofer,
            ayudantes: v.ayudantes
        },
        partidas: (v.detalle_de_ventas || []).map(d => {
            const cantidad = Number(d.cantidad) || 0;
            const factor = Number(d.factor_presentacion) || 1;
            const pu = Number(d.pu) || 0;
            return {
                idDetalle: d.id,
                idArticulo: d.id_articulo,
                ovActual: d.ov_direccionados,
                articulo: `${d.id_articulo || ''} - ${d.descripcion_articulo || ''}`,
                presentacion: d.presentaciones ? d.presentaciones.presentacion : '',
                cantidad,
                factor,
                unidades: cantidad * factor,
                pu,
                total: Number(d.total_partida ?? cantidad * factor * pu)
            };
        })
    }));

    $('mensaje-estado').classList.add('d-none');
    $('contenedor-tabla').classList.remove('d-none');
    poblarCedis();
    render();
}

/* ---------- Filtros ---------- */

function poblarCedis() {
    const select = $('filtro-cedis');
    const actual = select.value;
    const valores = [...new Set(pedidos.map(p => p.cedis).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    select.replaceChildren(new Option('Todos los cedis', ''));
    valores.forEach(v => select.appendChild(new Option(v, v)));
    if (valores.includes(actual)) select.value = actual;
}

function cumpleFiltros(p) {
    const termino = normalizar($('buscador').value);
    if (termino) {
        const texto = normalizar([
            p.folio, p.cliente, p.cedis, estatusDe(p),
            ...p.partidas.map(x => x.articulo)
        ].join(' '));
        if (!termino.split(/\s+/).every(w => texto.includes(w))) return false;
    }
    const cedis = $('filtro-cedis').value;
    return !cedis || p.cedis === cedis;
}

function colorEstatus(estatus) {
    return COLOR_ESTATUS[normalizar(estatus)] || 'secondary';
}

function renderPills(base) {
    const conteo = {};
    base.forEach(p => { const e = estatusDe(p); conteo[e] = (conteo[e] || 0) + 1; });
    const nombres = Object.keys(conteo).sort((a, b) => a.localeCompare(b, 'es'));
    if (estatusSeleccionado && !nombres.includes(estatusSeleccionado)) {
        nombres.push(estatusSeleccionado);
        conteo[estatusSeleccionado] = 0;
    }

    const contenedor = $('pills-estatus');
    contenedor.replaceChildren();

    const crear = (valor, etiqueta, cantidad, color) => {
        const activo = estatusSeleccionado === valor;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.estatus = valor;
        btn.className = `btn btn-sm rounded-pill ${activo ? 'btn-' + color : 'btn-outline-' + color}`;
        btn.setAttribute('aria-pressed', activo);
        btn.textContent = `${etiqueta} `;
        const n = document.createElement('span');
        n.className = `badge rounded-pill ${activo ? 'text-bg-light' : 'text-bg-' + color}`;
        n.textContent = cantidad;
        btn.appendChild(n);
        contenedor.appendChild(btn);
    };

    crear('', 'Todos', base.length, 'dark');
    nombres.forEach(n => crear(n, n, conteo[n], colorEstatus(n)));
}

/* ---------- Dibujo de la tabla ---------- */

function programacionHtml(p) {
    const g = p.programacion;
    const datos = [
        ['Fecha', fechaSolo(g.fecha)], ['Viaje', g.viaje], ['Orden', g.orden],
        ['Placas', g.placas], ['Chofer', g.chofer], ['Ayudantes', g.ayudantes]
    ].filter(([, valor]) => valor);

    if (!datos.length) return '<span class="text-muted">—</span>';
    return `<div class="programacion">${
        datos.map(([etiqueta, valor]) => `<span><b>${etiqueta}:</b> ${esc(valor)}</span>`).join('')
    }</div>`;
}

function partidasHtml(p) {
    if (!p.partidas.length) {
        return '<div class="sin-partidas">Este pedido no tiene partidas.</div>';
    }
    const total = p.partidas.reduce((s, x) => s + x.total, 0);
    const dir = normalizar(p.modalidad) === 'direccionado';

    return `
        <table class="table table-sm table-borderless tabla-partidas">
            <thead>
                <tr>
                    <th>Artículo</th>
                    <th>Presentación</th>
                    ${dir ? '<th>OV</th>' : ''}
                    <th class="cifra">Cantidad</th>
                    <th class="cifra">Factor</th>
                    <th class="cifra">Unidades</th>
                    <th class="cifra">Precio U.</th>
                    <th class="cifra">Total</th>
                </tr>
            </thead>
            <tbody>
                ${p.partidas.map(x => `
                    <tr>
                        <td>${esc(x.articulo)}</td>
                        <td>${esc(x.presentacion) || '<span class="text-muted">—</span>'}</td>
                        ${dir ? `<td>${Number(x.ovActual) ? esc(x.ovActual) : '<span class="text-muted">—</span>'}</td>` : ''}
                        <td class="cifra">${numero(x.cantidad)}</td>
                        <td class="cifra">${numero(x.factor)}</td>
                        <td class="cifra">${numero(x.unidades)}</td>
                        <td class="cifra">${dinero(x.pu)}</td>
                        <td class="cifra">${dinero(x.total)}</td>
                    </tr>`).join('')}
            </tbody>
            <tfoot>
                <tr>
                    <td colspan="${dir ? 7 : 6}" class="cifra">Total del pedido</td>
                    <td class="cifra">${dinero(total)}</td>
                </tr>
            </tfoot>
        </table>`;
}

function botonesAcciones(p) {
    if (!ctx) return '';
    return ACCIONES_ESPECIALES
        .filter(a => a.disponible(p, ctx))
        .map(a => `
            <button type="button" class="btn btn-sm ${esc(a.clase)}" data-accion="${esc(a.id)}" data-uuid="${esc(p.uuid)}">
                <i class="bi ${esc(a.icono)}"></i> ${esc(a.etiqueta)}
            </button>`)
        .join('');
}

function render() {
    const base = pedidos.filter(cumpleFiltros);
    renderPills(base);

    const filtrados = estatusSeleccionado
        ? base.filter(p => estatusDe(p) === estatusSeleccionado)
        : base;

    const partidasTotales = filtrados.reduce((s, p) => s + p.partidas.length, 0);
    $('contador').textContent =
        `Mostrando ${filtrados.length} de ${pedidos.length} pedidos · ${partidasTotales} partidas`;

    // Se reemplazan los <tbody> de pedidos; el <thead> se conserva
    $('tabla-pedidos').querySelectorAll('tbody').forEach(t => t.remove());

    if (!filtrados.length) {
        const msg = pedidos.length ? 'Ningún pedido coincide con la búsqueda o los filtros.' : 'No hay pedidos registrados.';
        $('tabla-pedidos').insertAdjacentHTML('beforeend',
            `<tbody><tr><td colspan="7" class="text-center text-muted py-4">${msg}</td></tr></tbody>`);
        return;
    }

    $('tabla-pedidos').insertAdjacentHTML('beforeend', filtrados.map(p => `
        <tbody class="pedido-grupo ${colapsados.has(p.uuid) ? 'colapsado' : ''}" data-uuid="${esc(p.uuid)}">
            <tr class="fila-pedido">
                <td class="text-nowrap">
                    <button type="button" class="btn-toggle" data-toggle="${esc(p.uuid)}" aria-label="Mostrar u ocultar partidas">
                        <i class="bi bi-chevron-down"></i>
                    </button>${esc(p.folio)}
                </td>
                <td class="text-nowrap">${esc(fechaHora(p.fecha))}</td>
                <td>${esc(p.cliente)}</td>
                <td>${esc(p.cedis)}</td>
                <td><span class="badge text-bg-${colorEstatus(estatusDe(p))}">${esc(estatusDe(p))}</span></td>
                <td>${programacionHtml(p)}</td>
                <td><div class="acciones-pedido">${botonesAcciones(p)}</div></td>
            </tr>
            <tr class="fila-partidas">
                <td colspan="7">${partidasHtml(p)}</td>
            </tr>
        </tbody>`).join(''));
}

/* ---------- Eventos ---------- */

$('pills-estatus').addEventListener('click', e => {
    const btn = e.target.closest('button[data-estatus]');
    if (!btn) return;
    estatusSeleccionado = btn.dataset.estatus;
    render();
});

$('buscador').addEventListener('input', render);
$('filtro-cedis').addEventListener('change', render);
$('btn-actualizar').addEventListener('click', arrancar);

$('btn-limpiar').addEventListener('click', () => {
    $('buscador').value = '';
    $('filtro-cedis').value = '';
    estatusSeleccionado = '';
    render();
});

$('btn-expandir').addEventListener('click', () => { colapsados.clear(); render(); });
$('btn-contraer').addEventListener('click', () => {
    pedidos.forEach(p => colapsados.add(p.uuid));
    render();
});

// Un solo manejador para todos los botones de la tabla
$('tabla-pedidos').addEventListener('click', e => {
    const toggle = e.target.closest('button[data-toggle]');
    if (toggle) {
        const uuid = toggle.dataset.toggle;
        const cerrado = toggle.closest('tbody').classList.toggle('colapsado');
        if (cerrado) colapsados.add(uuid); else colapsados.delete(uuid);
        return;
    }

    const boton = e.target.closest('button[data-accion]');
    if (!boton) return;
    const accion = ACCIONES_ESPECIALES.find(a => a.id === boton.dataset.accion);
    const pedido = pedidos.find(p => p.uuid === boton.dataset.uuid);
    if (accion && pedido) accion.ejecutar(pedido, ctx);
});

function arrancar() {
    const vigilante = setTimeout(() => {
        mostrarEstado('Está tardando más de lo normal. Abre la consola del navegador (F12) para ver el detalle.', 'warning');
    }, 8000);

    iniciar()
        .catch(err => {
            console.error(err);
            mostrarEstado('Error inesperado al cargar: ' + err.message, 'danger');
        })
        .finally(() => clearTimeout(vigilante));
}

document.addEventListener('DOMContentLoaded', arrancar);