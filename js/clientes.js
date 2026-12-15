/* =====================================================================
   Módulo de clientes
   Usa js/app.js para la sesión, el encabezado y los permisos.
   Qué clientes ve cada usuario lo decide la base de datos (políticas RLS);
   aquí solo se dibuja lo que llega.
   ===================================================================== */

const sb = App.sb;
const $ = id => document.getElementById(id);

const PAGINA = 100;                          // filas que se dibujan cada vez
const LECTURAS_VALIDAS = ['Todos', 'Cargados'];

const COLUMNAS = [
    ['num_cliente', 'Núm. cliente'], ['nombre', 'Nombre'], ['entidad', 'Entidad'], ['municipio', 'Municipio'],
    ['localidad', 'Localidad'], ['colonia', 'Colonia'], ['direccion', 'Dirección'], ['referencias', 'Referencias'],
    ['telefono', 'Teléfono'], ['coordenadas', 'Coordenadas'], ['ramo', 'Ramo'], ['link', 'Link'],
    ['quien_ingresa', 'Quién ingresa'], ['modalidad', 'Modalidad'], ['ruta', 'Ruta'], ['estatus', 'Estatus'],
    ['fecha_hora', 'Fecha y hora'], ['usuario', 'Usuario'], ['factura', 'Factura'],
    ['config_traslado', 'Config. traslado'], ['config_cedis', 'Config. CEDIS'], ['created_at', 'Creación']
];

let ctx = null;            // { user, perfil, permiso }
let clientes = [];         // todo lo que la base entregó
let filtrados = [];        // resultado de búsqueda y filtros
let mostrados = 0;
const modal = new bootstrap.Modal($('modal-cliente'));

/* ---------- Mensajes ---------- */

function estado(texto, tipo = 'secondary') {
    const e = $('estado');
    e.className = `alert alert-${tipo}`;
    e.textContent = texto;
}
const ocultar = (...ids) => ids.forEach(i => $(i).classList.add('d-none'));
const mostrar = (...ids) => ids.forEach(i => $(i).classList.remove('d-none'));

/* ---------- Carga ---------- */

async function cargar(forzar = false) {
    ocultar('contenedor', 'mensaje-denegado', 'btn-nuevo');
    mostrar('estado');
    estado('Cargando...');
    try {
        ctx = await App.iniciarPagina({ titulo: 'Clientes', tabla: 'clientes', forzar });
        if (!ctx) return;                                   // ya se redirigió al login

        const p = ctx.permiso;
        if (!p.puedeLeer || !LECTURAS_VALIDAS.includes(p.lectura)) {
            ocultar('estado');
            mostrar('mensaje-denegado');
            return;
        }
        if (p.puedeAgregar) mostrar('btn-nuevo');

        const { data, error } = await sb.from('clientes').select('*').order('num_cliente', { ascending: true });
        if (error) { estado('Error en la base de datos: ' + error.message, 'danger'); return; }

        clientes = data || [];
        dibujarEncabezado();
        aplicarFiltros();
        ocultar('estado');
        mostrar('contenedor');
    } catch (err) {
        console.error(err);
        estado('Error inesperado: ' + err.message, 'danger');
    }
}

/* ---------- Tabla ---------- */

// Con alcance "Cargados" solo se editan los clientes propios (la base lo exige igual)
const puedeEditarFila = c => ctx.permiso.puedeEditar &&
    (ctx.permiso.alcance === 'Todos' ||
     App.normalizar(c.quien_ingresa) === App.normalizar(ctx.perfil.ID_Usuario));

function dibujarEncabezado() {
    const fila = document.createElement('tr');
    COLUMNAS.forEach(([, titulo]) => {
        const th = document.createElement('th');
        th.textContent = titulo;
        fila.appendChild(th);
    });
    if (ctx.permiso.puedeEditar) {
        const th = document.createElement('th');
        th.textContent = 'Acciones';
        fila.appendChild(th);
    }
    $('encabezado').replaceChildren(fila);
}

function celda(c, campo) {
    const td = document.createElement('td');
    const v = c[campo];
    if (v === null || v === undefined || v === '') { td.textContent = '—'; return td; }

    if (campo === 'estatus') {
        const b = document.createElement('span');
        b.className = 'badge ' + (App.normalizar(v) === 'activo' ? 'text-bg-success' : 'text-bg-secondary');
        b.textContent = v;
        td.appendChild(b);
    } else if (campo === 'link') {
        try {
            const url = new URL(String(v));
            if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('protocolo');
            const a = document.createElement('a');
            a.href = url.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Abrir enlace';
            td.appendChild(a);
        } catch (e) { td.textContent = String(v); }
    } else {
        td.textContent = typeof v === 'object' ? JSON.stringify(v) : String(v);
    }
    return td;
}

function crearFila(c) {
    const tr = document.createElement('tr');
    COLUMNAS.forEach(([campo]) => tr.appendChild(celda(c, campo)));
    if (ctx.permiso.puedeEditar) {
        const td = document.createElement('td');
        if (puedeEditarFila(c)) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn-sm btn-primary';
            b.dataset.editar = c.num_cliente;
            b.innerHTML = '<i class="bi bi-pencil-square"></i> Editar';
            td.appendChild(b);
        }
        tr.appendChild(td);
    }
    return tr;
}

function aplicarFiltros() {
    const n = App.normalizar;
    const termino = n($('buscador').value);
    const estatus = $('filtro-estatus').value;
    const modalidad = $('filtro-modalidad').value;

    filtrados = clientes.filter(c => {
        if (estatus && n(c.estatus) !== n(estatus)) return false;
        if (modalidad === '__sin') { if (n(c.modalidad)) return false; }
        else if (modalidad && n(c.modalidad) !== n(modalidad)) return false;
        if (!termino) return true;
        const texto = n([c.num_cliente, c.nombre, c.telefono, c.ruta, c.municipio, c.colonia, c.quien_ingresa].join(' '));
        return termino.split(/\s+/).every(w => texto.includes(w));
    });

    mostrados = 0;
    $('cuerpo').replaceChildren();
    dibujarMas();
}

// Se dibujan por lotes para que la pantalla responda aunque haya cientos de clientes
function dibujarMas() {
    if (!filtrados.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = COLUMNAS.length + (ctx.permiso.puedeEditar ? 1 : 0);
        td.className = 'text-center text-muted py-4';
        td.textContent = clientes.length ? 'Ningún cliente coincide con la búsqueda o los filtros.'
                                         : 'No hay clientes registrados con tu configuración actual.';
        tr.appendChild(td);
        $('cuerpo').replaceChildren(tr);
    } else {
        const lote = filtrados.slice(mostrados, mostrados + PAGINA);
        const frag = document.createDocumentFragment();
        lote.forEach(c => frag.appendChild(crearFila(c)));
        $('cuerpo').appendChild(frag);
        mostrados += lote.length;
    }
    const quedan = filtrados.length - mostrados;
    $('pie-mas').classList.toggle('d-none', quedan <= 0);
    $('btn-mas').textContent = `Mostrar más (${quedan} restantes)`;
    $('contador').textContent = `Mostrando ${mostrados} de ${filtrados.length} clientes · ${clientes.length} en total`;
}

/* ---------- Alta y edición ---------- */

function limpiarFormulario() {
    $('form-cliente').querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
    ocultar('f-error');
}

function abrirNuevo() {
    limpiarFormulario();
    $('f-original').value = '';
    $('f-num').value = '';
    $('f-nombre').value = '';
    $('f-telefono').value = '';
    $('f-ruta').value = '';
    $('f-modalidad').value = '';
    $('f-estatus').value = 'Activo';
    $('modal-titulo').textContent = 'Nuevo cliente';
    modal.show();
}

function abrirEditar(num) {
    const c = clientes.find(x => String(x.num_cliente) === String(num));
    if (!c || !puedeEditarFila(c)) return;
    limpiarFormulario();
    $('f-original').value = c.num_cliente;
    $('f-num').value = c.num_cliente;
    $('f-nombre').value = c.nombre || '';
    $('f-telefono').value = c.telefono || '';
    $('f-ruta').value = c.ruta || '';
    $('f-modalidad').value = c.modalidad || '';
    $('f-estatus').value = c.estatus || 'Activo';
    $('modal-titulo').textContent = 'Editar cliente';
    modal.show();
}

async function guardar(e) {
    e.preventDefault();
    limpiarFormulario();

    const original = $('f-original').value;
    const datos = {
        nombre: $('f-nombre').value.trim(),
        telefono: $('f-telefono').value.trim() || null,
        ruta: $('f-ruta').value.trim() || null,
        modalidad: $('f-modalidad').value,
        estatus: $('f-estatus').value
    };

    let valido = true;
    if (!datos.nombre) { $('f-nombre').classList.add('is-invalid'); valido = false; }
    if (!datos.modalidad) { $('f-modalidad').classList.add('is-invalid'); valido = false; }
    if (!valido) { $('form-cliente').querySelector('.is-invalid').focus(); return; }

    const btn = $('btn-guardar');
    const spinner = btn.querySelector('.spinner-border');
    btn.disabled = true;
    spinner.classList.remove('d-none');

    try {
        let consulta;
        if (original) {
            consulta = sb.from('clientes').update(datos).eq('num_cliente', original).select('num_cliente');
        } else {
            // La base genera el número, pero no el responsable: sin esto el cliente no aparece para
            // quien tiene lectura "Cargados" ni se le puede vender.
            datos.quien_ingresa = ctx.perfil.ID_Usuario;
            consulta = sb.from('clientes').insert([datos]).select('num_cliente');
        }
        const { data, error } = await consulta;

        if (error) { $('f-error').textContent = 'No se pudo guardar: ' + error.message; mostrar('f-error'); return; }
        // Una política que bloquea el UPDATE no da error: simplemente no cambia ninguna fila
        if (!data || !data.length) {
            $('f-error').textContent = 'No se guardó ningún cambio. Es posible que no tengas permiso sobre este cliente.';
            mostrar('f-error');
            return;
        }

        modal.hide();
        App.avisar(original ? 'Cliente actualizado.' : `Cliente ${data[0].num_cliente} creado.`);
        await cargar();
    } catch (err) {
        console.error(err);
        $('f-error').textContent = 'Error inesperado: ' + err.message;
        mostrar('f-error');
    } finally {
        btn.disabled = false;
        spinner.classList.add('d-none');
    }
}

/* ---------- Eventos ---------- */

$('btn-actualizar').addEventListener('click', () => cargar(true));
$('btn-nuevo').addEventListener('click', abrirNuevo);
$('btn-mas').addEventListener('click', dibujarMas);
$('buscador').addEventListener('input', aplicarFiltros);
$('filtro-estatus').addEventListener('change', aplicarFiltros);
$('filtro-modalidad').addEventListener('change', aplicarFiltros);
$('form-cliente').addEventListener('submit', guardar);
$('form-cliente').addEventListener('input', e => e.target.classList.remove('is-invalid'));
$('cuerpo').addEventListener('click', e => {
    const b = e.target.closest('button[data-editar]');
    if (b) abrirEditar(b.dataset.editar);
});
$('modal-cliente').addEventListener('shown.bs.modal', () => $('f-nombre').focus());

document.addEventListener('DOMContentLoaded', () => cargar());