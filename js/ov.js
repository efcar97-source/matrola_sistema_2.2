/* =====================================================================
   Módulo OV: consulta de la tabla ordenes_de_venta
   La paginación, la búsqueda y los filtros se hacen en la base de datos,
   porque la tabla crece (hoy más de 2,400 órdenes).
   Usa js/app.js para sesión, encabezado y permisos.
   ===================================================================== */

const sb = App.sb;
const $ = id => document.getElementById(id);

const POR_PAGINA = 50;
const LECTURAS_VALIDAS = ['Todos'];
const ESTATUS_BADGE = { 'disponible': 'text-bg-success', 'no disponible': 'text-bg-secondary' };

let ctx = null;
let pagina = 0;
let total = 0;
let temporizador = null;

const mostrar = (...ids) => ids.forEach(i => $(i).classList.remove('d-none'));
const ocultar = (...ids) => ids.forEach(i => $(i).classList.add('d-none'));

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

/* ---------- Opciones de los filtros ---------- */

function llenarSelect(select, titulo, valores) {
    const actual = select.value;
    select.replaceChildren(new Option(titulo, ''));
    valores.forEach(v => select.appendChild(new Option(v === '__vacio' ? '(sin dato)' : v, v)));
    if ([...select.options].some(o => o.value === actual)) select.value = actual;
}

async function cargarOpciones() {
    const { data, error } = await sb.from('ordenes_de_venta')
        .select('planta, tipo_de_cemento, estatus').neq('id', 0).range(0, 19999);
    if (error) return;
    const unicos = campo => [...new Set((data || []).map(r => r[campo] || '__vacio'))]
        .sort((a, b) => a.localeCompare(b, 'es'));
    llenarSelect($('filtro-estatus'), 'Todos los estatus', unicos('estatus'));
    llenarSelect($('filtro-planta'), 'Todas las plantas', unicos('planta'));
    llenarSelect($('filtro-tipo'), 'Todos los tipos', unicos('tipo_de_cemento'));
}

/* ---------- Consulta ---------- */

// Quita los caracteres que tienen significado dentro de un filtro de la API
const limpiarTermino = t => String(t).replace(/[,()*%\\"']/g, ' ').trim();

function aplicarFiltro(consulta, columna, valor) {
    if (!valor) return consulta;
    return valor === '__vacio' ? consulta.is(columna, null) : consulta.eq(columna, valor);
}

async function consultar() {
    estado('Cargando órdenes de venta...');
    mostrar('estado');
    try {
        let q = sb.from('ordenes_de_venta')
            .select('id, clave_de_venta, producto, tipo_de_cemento, planta, cantidad, estatus, fecha, articulos (descripcion)',
                    { count: 'exact' })
            .neq('id', 0);                               // el id 0 es el marcador "sin OV"

        q = aplicarFiltro(q, 'estatus', $('filtro-estatus').value);
        q = aplicarFiltro(q, 'planta', $('filtro-planta').value);
        q = aplicarFiltro(q, 'tipo_de_cemento', $('filtro-tipo').value);

        const t = limpiarTermino($('buscador').value);
        if (t) {
            const partes = [`producto.ilike.*${t}*`, `planta.ilike.*${t}*`, `tipo_de_cemento.ilike.*${t}*`];
            if (/^\d+$/.test(t)) partes.push(`id.eq.${t}`, `clave_de_venta.eq.${t}`);
            q = q.or(partes.join(','));
        }

        const desde = pagina * POR_PAGINA;
        const { data, error, count } = await q
            .order('fecha', { ascending: false }).order('id', { ascending: false })
            .range(desde, desde + POR_PAGINA - 1);

        if (error) { estado('Error al consultar: ' + error.message, 'danger'); return; }
        total = count || 0;
        dibujar(data || []);
        ocultar('estado');
    } catch (err) {
        console.error(err);
        estado('Error inesperado al consultar: ' + err.message, 'danger');
    }
}

/* ---------- Tabla ---------- */

function celda(texto, clase) {
    const td = document.createElement('td');
    if (clase) td.className = clase;
    td.textContent = (texto === null || texto === undefined || texto === '') ? '—' : String(texto);
    return td;
}

function dibujar(filas) {
    const cuerpo = $('cuerpo');
    cuerpo.replaceChildren();

    if (!filas.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 9;
        td.className = 'text-center text-muted py-4';
        td.textContent = 'No hay órdenes de venta con esa búsqueda o esos filtros.';
        tr.appendChild(td);
        cuerpo.appendChild(tr);
    } else {
        const frag = document.createDocumentFragment();
        filas.forEach(o => {
            const tr = document.createElement('tr');
            tr.appendChild(celda(o.id));
            tr.appendChild(celda(o.clave_de_venta));
            tr.appendChild(celda(o.producto, 'col-nowrap'));
            tr.appendChild(celda(o.articulos && o.articulos.descripcion, 'col-descripcion'));
            tr.appendChild(celda(o.tipo_de_cemento));
            tr.appendChild(celda(o.planta, 'col-nowrap'));
            tr.appendChild(celda(o.cantidad, 'col-cifra'));

            const td = document.createElement('td');
            if (o.estatus) {
                const b = document.createElement('span');
                b.className = 'badge ' + (ESTATUS_BADGE[App.normalizar(o.estatus)] || 'text-bg-light border');
                b.textContent = o.estatus;
                td.appendChild(b);
            } else {
                td.textContent = '—';
            }
            tr.appendChild(td);
            tr.appendChild(celda(fecha(o.fecha), 'col-nowrap'));
            frag.appendChild(tr);
        });
        cuerpo.appendChild(frag);
    }

    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    const desde = total ? pagina * POR_PAGINA + 1 : 0;
    $('contador').textContent = `${total.toLocaleString('es-MX')} órdenes · mostrando ${desde}-${Math.min(total, (pagina + 1) * POR_PAGINA)}`;
    $('paginas').textContent = `Página ${pagina + 1} de ${paginas}`;
    $('btn-anterior').disabled = pagina === 0;
    $('btn-siguiente').disabled = pagina + 1 >= paginas;
}

/* ---------- Arranque y eventos ---------- */

async function cargar(forzar = false) {
    ocultar('contenedor', 'mensaje-denegado');
    mostrar('estado');
    estado('Cargando...');
    try {
        ctx = await App.iniciarPagina({ titulo: 'OV', tabla: 'ordenes_de_venta', forzar });
        if (!ctx) return;
        if (!ctx.permiso.puedeLeer || !LECTURAS_VALIDAS.includes(ctx.permiso.lectura)) {
            ocultar('estado');
            mostrar('mensaje-denegado');
            return;
        }
        mostrar('contenedor');
        await cargarOpciones();
        pagina = 0;
        await consultar();
    } catch (err) {
        console.error(err);
        estado('Error inesperado: ' + err.message, 'danger');
    }
}

function nuevaConsulta() { pagina = 0; consultar(); }

$('btn-actualizar').addEventListener('click', () => cargar(true));
$('buscador').addEventListener('input', () => { clearTimeout(temporizador); temporizador = setTimeout(nuevaConsulta, 350); });
['filtro-estatus', 'filtro-planta', 'filtro-tipo'].forEach(id => $(id).addEventListener('change', nuevaConsulta));
$('btn-limpiar').addEventListener('click', () => {
    $('buscador').value = '';
    ['filtro-estatus', 'filtro-planta', 'filtro-tipo'].forEach(id => { $(id).value = ''; });
    nuevaConsulta();
});
$('btn-anterior').addEventListener('click', () => { if (pagina > 0) { pagina--; consultar(); } });
$('btn-siguiente').addEventListener('click', () => { pagina++; consultar(); });

document.addEventListener('DOMContentLoaded', () => cargar());