/* =====================================================================
   Ayudas para mostrar el estatus contable en ventas.html
   No consulta la base: solo da formato a los datos que ya trae la venta
   (check_contable, total_pedido, importe_pagado).
   Se carga ANTES del script principal de ventas.html.
   ===================================================================== */

const COLOR_CONTABLE = {
    'Sin pago': 'secondary',
    'Parcial': 'warning',
    'Pagado': 'success',
    'Sin importe': 'light'
};

function escContable(v) {
    const d = document.createElement('div');
    d.textContent = v ?? '';
    return d.innerHTML;
}

function dineroMx(n) {
    return (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
}

// Saldo = total del pedido - lo pagado (nunca negativo)
function saldoDe(v) {
    const saldo = (Number(v.total_pedido) || 0) - (Number(v.importe_pagado) || 0);
    return Math.max(0, Math.round(saldo * 100) / 100);
}

// Texto del estatus contable de una venta
function estatusContableDe(v) {
    if (!(Number(v.total_pedido) > 0)) return 'Sin importe';
    const texto = String(v.check_contable ?? '').trim();
    return texto || 'Sin pago';
}

function badgeContable(v) {
    const estatus = estatusContableDe(v);
    const color = COLOR_CONTABLE[estatus] || 'secondary';
    return `<span class="badge badge-contable contable-${color}">${escContable(estatus)}</span>`;
}

// Las tres celdas que se agregan a cada fila de la tabla de ventas
function celdasContables(v) {
    const saldo = saldoDe(v);
    return `
        <td class="col-ajustada">${badgeContable(v)}</td>
        <td class="cifra-contable">${dineroMx(v.total_pedido)}</td>
        <td class="cifra-contable ${saldo > 0 ? 'saldo-pendiente' : 'saldo-cero'}">${dineroMx(saldo)}</td>`;
}