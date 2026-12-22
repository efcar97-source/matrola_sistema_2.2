/* =====================================================================
   Módulo OV: consulta, alta y edición de la tabla ordenes_de_venta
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
let ordenCampo = 'fecha';
let ordenDir = 'desc';
let filasPagina = new Map();      // id -> fila de la página que se está viendo (para editar)
let articulos = [];               // artículos para elegir el producto
const modal = new bootstrap.Modal($('modal-ov'));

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
    llenarLista('lista-plantas', unicos('planta'));
    llenarLista('lista-tipos', unicos('tipo_de_cemento'));
}

function llenarLista(id, valores) {
    const lista = $(id);
    lista.replaceChildren();
    valores.filter(v => v !== '__vacio').forEach(v => { const o = document.createElement('option'); o.value = v; lista.appendChild(o); });
}

async function cargarArticulos() {
    const { data } = await sb.from('articulos').select('id_articulo, descripcion').order('descripcion');
    articulos = data || [];
    const lista = $('lista-productos');
    lista.replaceChildren();
    articulos.forEach(a => {
        const o = document.createElement('option');
        o.value = a.id_articulo;
        o.label = a.descripcion || '';
        lista.appendChild(o);
    });
}

/* ---------- Orden ---------- */

function actualizarIconosOrden() {
    document.querySelectorAll('button[data-orden]').forEach(btn => {
        const icono = btn.querySelector('i');
        if (!icono) return;
        if (btn.dataset.orden === ordenCampo) {
            icono.className = ordenDir === 'asc' ? 'bi bi-arrow-up' : 'bi bi-arrow-down';
        } else {
            icono.className = 'bi bi-arrow-down-up';
        }
    });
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
            .order(ordenCampo, { ascending: ordenDir === 'asc' })
            .order('id', { ascending: false })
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
    filasPagina = new Map(filas.map(o => [o.id, o]));

    if (!filas.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = ctx.permiso.puedeEditar ? 10 : 9;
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
            if (ctx.permiso.puedeEditar) {
                const acc = document.createElement('td');
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'btn btn-sm btn-primary';
                b.dataset.editar = o.id;
                b.innerHTML = '<i class="bi bi-pencil-square"></i> Editar';
                acc.appendChild(b);
                tr.appendChild(acc);
            }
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

/* ---------- Alta y edición ---------- */

function limpiarFormulario() {
    $('form-ov').querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
    ocultar('ov-error');
}

function abrirNueva() {
    limpiarFormulario();
    $('form-ov').reset();
    $('ov-modo').value = 'nueva';
    $('ov-id').readOnly = false;
    $('ov-fecha').value = App.fechaLocal();
    $('ov-estatus').value = 'Disponible';
    $('ov-producto-ayuda').textContent = '';
    $('modal-ov-titulo').textContent = 'Agregar OV';
    modal.show();
}

function abrirEditar(id) {
    const o = filasPagina.get(Number(id));
    if (!o) return;
    limpiarFormulario();
    $('form-ov').reset();
    $('ov-modo').value = 'editar';
    $('ov-id').value = o.id;
    $('ov-id').readOnly = true;                      // el número identifica la OV y no se cambia
    $('ov-clave').value = o.clave_de_venta ?? '';
    $('ov-producto').value = o.producto || '';
    $('ov-planta').value = o.planta || '';
    $('ov-tipo').value = o.tipo_de_cemento || '';
    $('ov-cantidad').value = o.cantidad ?? '';
    $('ov-fecha').value = o.fecha || '';
    $('ov-estatus').value = o.estatus || 'Disponible';
    $('ov-producto-ayuda').textContent = 'Si la OV ya está asignada a un pedido, el producto no se puede cambiar.';
    $('modal-ov-titulo').textContent = `Editar OV ${o.id}`;
    modal.show();
}

function errorFormulario(texto) {
    $('ov-error').textContent = texto;
    mostrar('ov-error');
}

function mensajeDeError(error) {
    if (error.code === '23505') return 'Ya existe una OV con ese número.';
    if (error.code === '23503') return 'El producto no existe en el catálogo de artículos.';
    if (error.code === '42501') return 'No tienes permiso para guardar esta OV.';
    return error.message;
}

async function guardarOv(e) {
    e.preventDefault();
    limpiarFormulario();
    const nueva = $('ov-modo').value === 'nueva';

    const entero = (id, min, max) => {
        const v = $(id).value.trim();
        if (v === '') return { vacio: true };
        const n = Number(v);
        return Number.isInteger(n) && n >= min && n <= max ? { valor: n } : { malo: true };
    };
    const num = entero('ov-id', 1, 2147483647);
    const clave = entero('ov-clave', 1, 2147483647);
    const cantidad = entero('ov-cantidad', 1, 32767);
    const producto = $('ov-producto').value.trim();
    const tipo = $('ov-tipo').value.trim();

    let valido = true;
    const marcar = (id, malo) => { if (malo) { $(id).classList.add('is-invalid'); valido = false; } };
    if (nueva) marcar('ov-id', num.vacio || num.malo);
    marcar('ov-clave', clave.vacio || clave.malo);
    marcar('ov-tipo', !tipo);
    marcar('ov-cantidad', cantidad.malo);
    marcar('ov-producto', !producto || (articulos.length > 0 && !articulos.some(a => a.id_articulo === producto)));
    if (!valido) { $('form-ov').querySelector('.is-invalid').focus(); return; }

    const datos = {
        clave_de_venta: clave.valor,
        producto,
        planta: $('ov-planta').value.trim() || null,
        tipo_de_cemento: tipo,
        cantidad: cantidad.vacio ? null : cantidad.valor,
        fecha: $('ov-fecha').value || null,
        estatus: $('ov-estatus').value
    };

    const btn = $('ov-guardar');
    const spinner = btn.querySelector('.spinner-border');
    btn.disabled = true;
    spinner.classList.remove('d-none');
    try {
        const consulta = nueva
            ? sb.from('ordenes_de_venta').insert([{ id: num.valor, ...datos }]).select('id')
            : sb.from('ordenes_de_venta').update(datos).eq('id', Number($('ov-id').value)).select('id');
        const { data, error } = await consulta;

        if (error) { errorFormulario('No se pudo guardar: ' + mensajeDeError(error)); return; }
        // Una política que bloquea el UPDATE no da error: simplemente no cambia ninguna fila
        if (!data || !data.length) { errorFormulario('No se guardó ningún cambio. Es posible que no tengas permiso.'); return; }

        modal.hide();
        App.avisar(nueva ? `OV ${data[0].id} agregada.` : `OV ${data[0].id} actualizada.`);
        if (nueva) { $('buscador').value = String(data[0].id); pagina = 0; }   // se muestra la OV recién creada
        await Promise.all([consultar(), cargarOpciones()]);
    } catch (err) {
        console.error(err);
        errorFormulario('Error inesperado: ' + err.message);
    } finally {
        btn.disabled = false;
        spinner.classList.add('d-none');
    }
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
        $('btn-nueva').classList.toggle('d-none', !ctx.permiso.puedeAgregar);
        $('th-acciones').classList.toggle('d-none', !ctx.permiso.puedeEditar);
        await Promise.all([cargarOpciones(), cargarArticulos()]);
        pagina = 0;
        await consultar();
        actualizarIconosOrden();
    } catch (err) {
        console.error(err);
        estado('Error inesperado: ' + err.message, 'danger');
    }
}

function nuevaConsulta() { pagina = 0; consultar(); }

$('btn-actualizar').addEventListener('click', () => cargar(true));
$('btn-nueva').addEventListener('click', abrirNueva);
$('form-ov').addEventListener('submit', guardarOv);
$('form-ov').addEventListener('input', e => e.target.classList.remove('is-invalid'));
$('cuerpo').addEventListener('click', e => {
    const b = e.target.closest('button[data-editar]');
    if (b) abrirEditar(b.dataset.editar);
});
$('modal-ov').addEventListener('shown.bs.modal', () => ($('ov-modo').value === 'nueva' ? $('ov-id') : $('ov-planta')).focus());
$('buscador').addEventListener('input', () => { clearTimeout(temporizador); temporizador = setTimeout(nuevaConsulta, 350); });
['filtro-estatus', 'filtro-planta', 'filtro-tipo'].forEach(id => $(id).addEventListener('change', nuevaConsulta));
$('btn-limpiar').addEventListener('click', () => {
    $('buscador').value = '';
    ['filtro-estatus', 'filtro-planta', 'filtro-tipo'].forEach(id => { $(id).value = ''; });
    nuevaConsulta();
});
$('btn-anterior').addEventListener('click', () => { if (pagina > 0) { pagina--; consultar(); } });
$('btn-siguiente').addEventListener('click', () => { pagina++; consultar(); });

// Ordenamiento por columna
document.querySelectorAll('button[data-orden]').forEach(btn => {
    btn.addEventListener('click', () => {
        const campo = btn.dataset.orden;
        if (ordenCampo === campo) {
            ordenDir = ordenDir === 'asc' ? 'desc' : 'asc';
        } else {
            ordenCampo = campo;
            ordenDir = 'asc';
        }
        actualizarIconosOrden();
        nuevaConsulta();
    });
});

document.addEventListener('DOMContentLoaded', () => cargar());