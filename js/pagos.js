/* =====================================================================
   Módulo de pagos
   - Verifica el permiso en Config_Lectura (tabla "pagos")
   - Registra el pago en "pagos"
   - Aplica el pago a uno o varios pedidos en "detalle_de_pagos"
   Las reglas (pedido entregado, sin pasarse del saldo, check_contable)
   las valida la base de datos con triggers; aquí solo se adelantan
   para avisar rápido al usuario.
   ===================================================================== */

const sb = window.supabase.createClient(
    'https://dolbhhrowpaksvqmwokk.supabase.co',
    'sb_publishable_5-ZXe7byllhYjiq4QNjZsQ_3MJAftKA',
    { auth: { persistSession: true, autoRefreshToken: true } }
);

const PERMISOS_ALTA = ['ADDS_ONLY', 'ADDS_AND_UPDATES', 'ALL_CHANGES'];

let pedidos = [];            // pedidos entregados con saldo
const montos = new Map();    // uuid_ventas -> centavos aplicados

const $ = id => document.getElementById(id);

/* ---------- Utilidades ---------- */

function esc(v) {
    const d = document.createElement('div');
    d.textContent = v ?? '';
    return d.innerHTML;
}
function normalizar(v) {
    return String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
// Se trabaja en centavos para evitar errores de redondeo con decimales
const aCentavos = n => Math.round((Number(n) || 0) * 100);
const dinero = c => (c / 100).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

function fechaLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function mostrarEstado(texto, tipo = 'secondary') {
    const m = $('mensaje-estado');
    m.className = `alert alert-${tipo}`;
    m.textContent = texto;
}
function mostrarError(texto) {
    const e = $('mensaje-error');
    e.textContent = texto;
    e.classList.remove('d-none');
}
function limpiarError() {
    $('mensaje-error').classList.add('d-none');
}

/* ---------- Arranque: sesión y permisos ---------- */

async function iniciar() {
    const { data: { user }, error: authError } = await sb.auth.getUser();
    if (authError || !user) {
        mostrarEstado('No has iniciado sesión. Vuelve al menú e inicia sesión.', 'warning');
        return;
    }

    const { data: permiso, error: permisoError } = await sb
        .from('Config_Lectura')
        .select('permiso_lectura, permiso_escritura')
        .eq('id_usuario', user.id)
        .eq('tabla', 'pagos')
        .maybeSingle();

    if (permisoError) {
        mostrarEstado('Error al verificar permisos: ' + permisoError.message, 'danger');
        return;
    }
    if (!permiso || !PERMISOS_ALTA.includes(permiso.permiso_escritura || '')) {
        $('mensaje-estado').classList.add('d-none');
        $('mensaje-denegado').classList.remove('d-none');
        return;
    }

    $('fecha_pago').value = fechaLocal();
    $('mensaje-estado').classList.add('d-none');
    $('contenido').classList.remove('d-none');

    await Promise.all([cargarCedisUsuario(user.id), cargarPedidos(), cargarUltimosPagos()]);
}

async function cargarCedisUsuario(authId) {
    const { data } = await sb.from('usuarios')
        .select('Cedis')
        .eq('auth_user_id', authId)
        .eq('Estatus', 'Activo');

    const lista = [...new Set((data || []).map(f => f.Cedis).filter(Boolean))];
    if (lista.length === 1) {
        $('cedis').value = lista[0];
    } else {
        $('cedis').placeholder = 'Escribe el cedis';
    }
}

/* ---------- Pedidos con saldo ---------- */

async function cargarPedidos() {
    const { data, error } = await sb
        .from('ventas')
        .select('uuid_ventas, id_pedido, cedis, estatus, fecha_y_hora, total_pedido, importe_pagado, clientes (nombre)')
        .ilike('estatus', 'entregado')
        .order('fecha_y_hora', { ascending: true });

    if (error) {
        $('cuerpo-pedidos').innerHTML =
            `<tr><td colspan="7" class="text-center text-danger py-4">Error al cargar pedidos: ${esc(error.message)}</td></tr>`;
        return;
    }

    pedidos = (data || [])
        .map(v => ({
            uuid: v.uuid_ventas,
            folio: v.id_pedido || 'S/N',
            cliente: v.clientes ? v.clientes.nombre : '',
            cedis: v.cedis || '',
            total: aCentavos(v.total_pedido),
            pagado: aCentavos(v.importe_pagado)
        }))
        .map(p => ({ ...p, saldo: p.total - p.pagado }))
        .filter(p => p.total > 0 && p.saldo > 0);

    // Se descartan montos de pedidos que ya no existen en la lista
    [...montos.keys()].forEach(uuid => { if (!pedidos.some(p => p.uuid === uuid)) montos.delete(uuid); });

    renderPedidos();
    actualizarTotales();
}

function renderPedidos() {
    const termino = normalizar($('buscador').value.trim());
    const visibles = pedidos.filter(p =>
        !termino || termino.split(/\s+/).every(w => normalizar(`${p.folio} ${p.cliente} ${p.cedis}`).includes(w))
    );

    if (!visibles.length) {
        const msg = pedidos.length
            ? 'Ningún pedido coincide con la búsqueda.'
            : 'No hay pedidos entregados con saldo pendiente.';
        $('cuerpo-pedidos').innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">${msg}</td></tr>`;
        return;
    }

    $('cuerpo-pedidos').innerHTML = visibles.map(p => {
        const aplicado = montos.get(p.uuid) || 0;
        return `
            <tr class="${aplicado > 0 ? 'fila-aplicada' : ''}" data-uuid="${esc(p.uuid)}">
                <td class="fw-semibold">${esc(p.folio)}</td>
                <td>${esc(p.cliente)}</td>
                <td>${esc(p.cedis)}</td>
                <td class="cifra">${dinero(p.total)}</td>
                <td class="cifra">${dinero(p.pagado)}</td>
                <td class="cifra fw-semibold">${dinero(p.saldo)}</td>
                <td class="col-monto">
                    <input type="number" class="form-control form-control-sm input-monto"
                           min="0" max="${p.saldo / 100}" step="0.01"
                           value="${aplicado ? aplicado / 100 : ''}" placeholder="0.00"
                           aria-label="Monto a aplicar al pedido ${esc(p.folio)}">
                </td>
            </tr>`;
    }).join('');
}

/* ---------- Totales y reparto ---------- */

function totalAplicado() {
    let t = 0;
    montos.forEach(c => { t += c; });
    return t;
}

function actualizarTotales() {
    const importe = aCentavos($('importe').value);
    const aplicado = totalAplicado();
    const restante = importe - aplicado;

    $('total-aplicado').textContent = dinero(aplicado);
    const r = $('total-restante');
    r.textContent = dinero(restante);
    r.classList.remove('exacto', 'sobra', 'excede');
    if (importe > 0) {
        r.classList.add(restante === 0 ? 'exacto' : restante > 0 ? 'sobra' : 'excede');
    }
}

// Cuando se escribe un monto en un pedido
$('cuerpo-pedidos').addEventListener('input', e => {
    const input = e.target.closest('.input-monto');
    if (!input) return;
    const fila = input.closest('tr');
    const pedido = pedidos.find(p => p.uuid === fila.dataset.uuid);
    if (!pedido) return;

    let c = aCentavos(input.value);
    if (c < 0) c = 0;
    if (c > pedido.saldo) {            // nunca más que el saldo del pedido
        c = pedido.saldo;
        input.value = c / 100;
    }
    if (c > 0) montos.set(pedido.uuid, c); else montos.delete(pedido.uuid);

    fila.classList.toggle('fila-aplicada', c > 0);
    actualizarTotales();
});

// Reparte el importe del pago empezando por los pedidos más antiguos
$('btn-repartir').addEventListener('click', () => {
    let disponible = aCentavos($('importe').value);
    if (disponible <= 0) {
        mostrarError('Escribe primero el importe del pago para poder repartirlo.');
        return;
    }
    limpiarError();
    montos.clear();
    for (const p of pedidos) {          // pedidos ya viene ordenado por fecha ascendente
        if (disponible <= 0) break;
        const aplicar = Math.min(p.saldo, disponible);
        montos.set(p.uuid, aplicar);
        disponible -= aplicar;
    }
    renderPedidos();
    actualizarTotales();
});

$('btn-limpiar-montos').addEventListener('click', () => {
    montos.clear();
    renderPedidos();
    actualizarTotales();
});

$('buscador').addEventListener('input', renderPedidos);
$('importe').addEventListener('input', actualizarTotales);
$('form-pago').addEventListener('input', e => e.target.classList.remove('is-invalid'));

/* ---------- Guardar ---------- */

function validar() {
    let ok = true;
    const marcar = (el, malo) => { el.classList.toggle('is-invalid', malo); if (malo) ok = false; };

    marcar($('modalidad'), !$('modalidad').value);
    marcar($('importe'), aCentavos($('importe').value) <= 0);
    marcar($('fecha_pago'), !$('fecha_pago').value);

    if (!ok) {
        mostrarError('Revisa los campos marcados en rojo.');
        return false;
    }
    if (totalAplicado() > aCentavos($('importe').value)) {
        mostrarError('Lo aplicado a pedidos supera el importe del pago. Ajusta los montos.');
        return false;
    }
    return true;
}

function bloquearGuardar(bloqueado) {
    const btn = $('btn-guardar');
    btn.disabled = bloqueado;
    btn.querySelector('.spinner-border').classList.toggle('d-none', !bloqueado);
    btn.querySelector('.texto-btn').textContent = bloqueado ? 'Guardando...' : 'Guardar pago';
}

$('form-pago').addEventListener('submit', async e => {
    e.preventDefault();
    limpiarError();
    if (!validar()) return;

    const importeCent = aCentavos($('importe').value);
    const aplicado = totalAplicado();

    // Un pago puede guardarse sin aplicar (queda "Sin vincular"), pero se avisa
    if (aplicado === 0 &&
        !confirm('No aplicaste este pago a ningún pedido. Quedará como "Sin vincular". ¿Guardarlo así?')) {
        return;
    }
    if (aplicado > 0 && aplicado < importeCent &&
        !confirm(`Quedan ${dinero(importeCent - aplicado)} sin aplicar. El pago quedará vinculado de forma parcial. ¿Continuar?`)) {
        return;
    }

    bloquearGuardar(true);
    try {
        // 1) Registrar el pago (usuario y fecha_hora los pone la base)
        const { data: pago, error: errPago } = await sb.from('pagos').insert([{
            modalidad: $('modalidad').value,
            importe: importeCent / 100,
            fecha_pago: $('fecha_pago').value,
            bancos: $('bancos').value.trim() || null,
            cedis: $('cedis').value.trim() || null,
            check_factura: $('check_factura').value.trim() || null,
            val_pago_efec: $('val_pago_efec').value.trim() || null
        }]).select('id_pago').single();

        if (errPago) throw new Error('No se pudo guardar el pago: ' + errPago.message);

        // 2) Aplicarlo a los pedidos, en una sola operación
        if (aplicado > 0) {
            const filas = [...montos.entries()].map(([uuid, c]) => ({
                id_pago: pago.id_pago,
                uuid_ventas: uuid,
                cant_pago: c / 100
            }));
            const { error: errDet } = await sb.from('detalle_de_pagos').insert(filas);
            if (errDet) {
                await cargarUltimosPagos();
                await cargarPedidos();
                throw new Error(
                    `El pago #${pago.id_pago} se guardó, pero no se pudo aplicar a los pedidos: ${errDet.message}. ` +
                    'Quedó como "Sin vincular".'
                );
            }
        }

        alert(`¡Pago #${pago.id_pago} guardado con éxito!`);
        $('form-pago').reset();
        $('fecha_pago').value = fechaLocal();
        montos.clear();
        await Promise.all([cargarPedidos(), cargarUltimosPagos()]);
        actualizarTotales();

    } catch (err) {
        mostrarError(err.message);
    } finally {
        bloquearGuardar(false);
    }
});

/* ---------- Últimos pagos ---------- */

async function cargarUltimosPagos() {
    const { data, error } = await sb
        .from('pagos')
        .select('id_pago, fecha_pago, modalidad, bancos, cedis, importe, check_vinculacion')
        .order('id_pago', { ascending: false })
        .limit(10);

    const tbody = $('cuerpo-pagos');
    if (error) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-danger py-3">No se pudieron cargar los pagos: ${esc(error.message)}</td></tr>`;
        return;
    }
    if (!data.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-3">Todavía no hay pagos registrados.</td></tr>';
        return;
    }

    const colorVinc = { 'Vinculado': 'success', 'Parcial': 'warning', 'Sin vincular': 'secondary' };
    tbody.innerHTML = data.map(p => `
        <tr>
            <td>${esc(p.id_pago)}</td>
            <td>${esc(p.fecha_pago)}</td>
            <td>${esc(p.modalidad)}</td>
            <td>${esc(p.bancos || '')}</td>
            <td>${esc(p.cedis || '')}</td>
            <td class="cifra">${dinero(aCentavos(p.importe))}</td>
            <td><span class="badge text-bg-${colorVinc[p.check_vinculacion] || 'secondary'}">${esc(p.check_vinculacion)}</span></td>
        </tr>`).join('');
}

function arrancar() {
    // Si algo se queda esperando, se avisa en pantalla en vez de quedar en "Cargando..."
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