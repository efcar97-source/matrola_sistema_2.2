/* =====================================================================
   Módulo Pagos (historial)
   Lee la vista pagos_con_detalle (pagos + detalle_de_pagos): un renglón por
   pago y pedido pagado. Aquí se agrupan por pago.
   Qué pagos ve cada usuario lo decide la base de datos (políticas RLS).
   Usa js/app.js para sesión, encabezado y permisos.
   ===================================================================== */

const sb = App.sb;
const $ = id => document.getElementById(id);

const LIMITE_RENGLONES = 2000;       // tope de renglones por consulta; se acota con las fechas
const POR_LOTE = 50;                 // pagos que se dibujan cada vez
const LECTURAS_VALIDAS = ['Todos', 'Cargados'];

let pagos = [];                      // pagos agrupados (cada uno con su lista de pedidos)
let filtrados = [];
let mostrados = 0;

const mostrar = (...ids) => ids.forEach(i => $(i).classList.remove('d-none'));
const ocultar = (...ids) => ids.forEach(i => $(i).classList.add('d-none'));
const dinero = n => (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const redondear = n => Math.round((Number(n) || 0) * 100) / 100;

function estado(texto, tipo = 'secondary') {
    const e = $('estado');
    e.className = `alert alert-${tipo}`;
    e.textContent = texto;
}

const fecha = v => {
    if (!v) return '';
    const [y, m, d] = String(v).split('-');
    return `${d}/${m}/${y}`;
};

/* ---------- Carga y agrupación ---------- */

async function consultar() {
    estado('Cargando pagos...');
    mostrar('estado');
    try {
        let q = sb.from('pagos_con_detalle').select('*');
        if ($('fecha-desde').value) q = q.gte('fecha_pago', $('fecha-desde').value);
        if ($('fecha-hasta').value) q = q.lte('fecha_pago', $('fecha-hasta').value);

        const { data, error } = await q
            .order('fecha_pago', { ascending: false }).order('id_pago', { ascending: false })
            .limit(LIMITE_RENGLONES);
        if (error) { estado('Error al consultar: ' + error.message, 'danger'); return; }

        const renglones = data || [];
        $('aviso-limite').classList.toggle('d-none', renglones.length < LIMITE_RENGLONES);
        $('aviso-limite').textContent = `Se muestran los ${LIMITE_RENGLONES.toLocaleString('es-MX')} renglones más recientes. ` +
                                        'Acota con las fechas para ver el resto.';

        // Un pago puede cubrir varios pedidos: se agrupa por id_pago
        const mapa = new Map();
        renglones.forEach(r => {
            let p = mapa.get(r.id_pago);
            if (!p) {
                p = {
                    id: r.id_pago, fecha: r.fecha_pago, modalidad: r.modalidad, banco: r.bancos, cedis: r.cedis,
                    importe: Number(r.importe_pago) || 0, vinculacion: r.check_vinculacion, factura: r.check_factura,
                    pedidos: []
                };
                mapa.set(r.id_pago, p);
            }
            if (r.uuid_ventas) {
                p.pedidos.push({ folio: r.id_pedido, monto: Number(r.monto_aplicado) || 0, pagado: !!r.pedido_pagado });
            }
        });

        pagos = [...mapa.values()].map(p => {
            p.aplicado = redondear(p.pedidos.reduce((s, x) => s + x.monto, 0));
            p.pendiente = redondear(p.importe - p.aplicado);
            return p;
        });

        llenarOpciones();
        aplicarFiltros();
        ocultar('estado');
    } catch (err) {
        console.error(err);
        estado('Error inesperado al consultar: ' + err.message, 'danger');
    }
}

function llenarSelect(select, titulo, valores) {
    const actual = select.value;
    select.replaceChildren(new Option(titulo, ''));
    [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
        .forEach(v => select.appendChild(new Option(v, v)));
    if ([...select.options].some(o => o.value === actual)) select.value = actual;
}

function llenarOpciones() {
    llenarSelect($('filtro-modalidad'), 'Todas las modalidades', pagos.map(p => p.modalidad));
    llenarSelect($('filtro-cedis'), 'Todos los cedis', pagos.map(p => p.cedis));
}

/* ---------- Filtros y resumen ---------- */

function aplicarFiltros() {
    const n = App.normalizar;
    const termino = n($('buscador').value);
    const modalidad = $('filtro-modalidad').value;
    const cedis = $('filtro-cedis').value;
    const aplicacion = $('filtro-aplicacion').value;

    filtrados = pagos.filter(p => {
        if (modalidad && p.modalidad !== modalidad) return false;
        if (cedis && p.cedis !== cedis) return false;
        if (aplicacion === 'pendiente' && p.pendiente <= 0) return false;
        if (aplicacion === 'total' && p.pendiente > 0) return false;
        if (!termino) return true;
        const texto = n([p.id, p.banco, p.modalidad, ...p.pedidos.map(x => x.folio)].join(' '));
        return termino.split(/\s+/).every(w => texto.includes(w));
    });

    $('r-pagos').textContent = filtrados.length.toLocaleString('es-MX');
    $('r-importe').textContent = dinero(filtrados.reduce((s, p) => s + p.importe, 0));
    $('r-aplicado').textContent = dinero(filtrados.reduce((s, p) => s + p.aplicado, 0));
    $('r-pendiente').textContent = dinero(filtrados.reduce((s, p) => s + Math.max(p.pendiente, 0), 0));

    mostrados = 0;
    $('cuerpo').replaceChildren();
    dibujarMas();
}

/* ---------- Tabla ---------- */

function celda(texto, clase) {
    const td = document.createElement('td');
    if (clase) td.className = clase;
    td.textContent = (texto === null || texto === undefined || texto === '') ? '—' : String(texto);
    return td;
}

function celdaPedidos(p) {
    const td = document.createElement('td');
    if (!p.pedidos.length) {
        const s = document.createElement('span');
        s.className = 'sin-pedidos';
        s.textContent = 'Sin pedidos aplicados';
        td.appendChild(s);
        return td;
    }
    const caja = document.createElement('div');
    caja.className = 'pedidos-pagados';
    p.pedidos.forEach(x => {
        const chip = document.createElement('span');
        chip.className = 'chip-pedido';
        chip.appendChild(document.createTextNode(x.folio || 'S/N'));
        const monto = document.createElement('b');
        monto.textContent = dinero(x.monto);
        chip.appendChild(monto);
        if (x.pagado) {
            const ok = document.createElement('i');
            ok.className = 'bi bi-check-circle-fill';
            ok.title = 'Pedido pagado por completo';
            chip.appendChild(ok);
        }
        caja.appendChild(chip);
    });
    td.appendChild(caja);
    return td;
}

function celdaVinculacion(p) {
    const td = document.createElement('td');
    if (!p.vinculacion) { td.textContent = '—'; return td; }
    const b = document.createElement('span');
    const ok = App.normalizar(p.vinculacion).startsWith('vinculado') || App.normalizar(p.vinculacion) === 'si';
    b.className = 'badge ' + (ok ? 'text-bg-success' : 'text-bg-warning');
    b.textContent = p.vinculacion;
    td.appendChild(b);
    return td;
}

function crearFila(p) {
    const tr = document.createElement('tr');
    tr.appendChild(celda(p.id));
    tr.appendChild(celda(fecha(p.fecha), 'col-nowrap'));
    tr.appendChild(celda(p.modalidad));
    tr.appendChild(celda(p.banco));
    tr.appendChild(celda(p.cedis));
    tr.appendChild(celda(dinero(p.importe), 'col-cifra'));
    tr.appendChild(celdaPedidos(p));
    tr.appendChild(celda(dinero(p.aplicado), 'col-cifra'));
    tr.appendChild(celda(dinero(p.pendiente), 'col-cifra'));
    tr.appendChild(celdaVinculacion(p));
    return tr;
}

function dibujarMas() {
    if (!filtrados.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 10;
        td.className = 'text-center text-muted py-4';
        td.textContent = pagos.length ? 'Ningún pago coincide con la búsqueda o los filtros.' : 'No hay pagos registrados.';
        tr.appendChild(td);
        $('cuerpo').replaceChildren(tr);
    } else {
        const lote = filtrados.slice(mostrados, mostrados + POR_LOTE);
        const frag = document.createDocumentFragment();
        lote.forEach(p => frag.appendChild(crearFila(p)));
        $('cuerpo').appendChild(frag);
        mostrados += lote.length;
    }
    const quedan = filtrados.length - mostrados;
    $('pie-mas').classList.toggle('d-none', quedan <= 0);
    $('btn-mas').textContent = `Mostrar más (${quedan} restantes)`;
    $('contador').textContent = `Mostrando ${mostrados} de ${filtrados.length} pagos · ${pagos.length} en la consulta`;
}

/* ---------- Arranque y eventos ---------- */

async function cargar(forzar = false) {
    ocultar('contenedor', 'resumen', 'mensaje-denegado', 'aviso-limite');
    mostrar('estado');
    estado('Cargando...');
    try {
        const ctx = await App.iniciarPagina({ titulo: 'Pagos', tabla: 'pagos', forzar });
        if (!ctx) return;
        if (!ctx.permiso.puedeLeer || !LECTURAS_VALIDAS.includes(ctx.permiso.lectura)) {
            ocultar('estado');
            mostrar('mensaje-denegado');
            return;
        }
        mostrar('contenedor', 'resumen');
        await consultar();
    } catch (err) {
        console.error(err);
        estado('Error inesperado: ' + err.message, 'danger');
    }
}

$('btn-actualizar').addEventListener('click', () => cargar(true));
$('btn-mas').addEventListener('click', dibujarMas);
$('buscador').addEventListener('input', aplicarFiltros);
['filtro-modalidad', 'filtro-cedis', 'filtro-aplicacion'].forEach(id => $(id).addEventListener('change', aplicarFiltros));
// Las fechas acotan la consulta en la base de datos
['fecha-desde', 'fecha-hasta'].forEach(id => $(id).addEventListener('change', consultar));
$('btn-limpiar').addEventListener('click', () => {
    const habiaFechas = $('fecha-desde').value || $('fecha-hasta').value;
    ['buscador', 'fecha-desde', 'fecha-hasta', 'filtro-modalidad', 'filtro-cedis', 'filtro-aplicacion'].forEach(id => { $(id).value = ''; });
    if (habiaFechas) consultar(); else aplicarFiltros();
});

document.addEventListener('DOMContentLoaded', () => cargar());