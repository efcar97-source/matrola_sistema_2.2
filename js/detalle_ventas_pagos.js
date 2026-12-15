/* =====================================================================
   Pagos del pedido (detalle_venta.html)
   - Resumen contable: total, pagado, saldo y estatus
   - Historial de pagos aplicados al pedido (detalle_de_pagos + pagos)

   Depende de:
     - "sb" (cliente de Supabase) definido en el script principal de la página
     - contable.js (dineroMx, escContable, badgeContable, saldoDe)
   Se carga DESPUÉS del script principal de detalle_venta.html.
   ===================================================================== */

(function () {
    const uuid = new URLSearchParams(window.location.search).get('uuid');
    const contenedor = document.getElementById('seccion-pagos');
    if (!uuid || !contenedor) return;

    function aviso(texto) {
        contenedor.innerHTML = `<h3>Pagos del pedido</h3><div class="sin-pagos">${escContable(texto)}</div>`;
    }

    function resumenHtml(venta) {
        const saldo = saldoDe(venta);
        return `
            <div class="resumen-pagos">
                <div class="dato-resumen"><small>Total del pedido</small><strong>${dineroMx(venta.total_pedido)}</strong></div>
                <div class="dato-resumen"><small>Pagado</small><strong>${dineroMx(venta.importe_pagado)}</strong></div>
                <div class="dato-resumen"><small>Saldo</small><strong>${dineroMx(saldo)}</strong></div>
                <div class="dato-resumen"><small>Estatus contable</small><strong>${badgeContable(venta)}</strong></div>
            </div>`;
    }

    function tablaHtml(venta, pagos) {
        if (!pagos.length) {
            return '<div class="sin-pagos">Este pedido todavía no tiene pagos aplicados.</div>';
        }
        const total = Number(venta.total_pedido) || 0;
        let acumulado = 0;

        const filas = pagos.map(p => {
            acumulado += Number(p.cant_pago) || 0;
            const saldoDespues = Math.max(0, Math.round((total - acumulado) * 100) / 100);
            return `
                <tr>
                    <td>#${escContable(p.id_pago)}</td>
                    <td>${escContable(p.fecha_pago || '')}</td>
                    <td>${escContable(p.modalidad || '')}</td>
                    <td>${escContable(p.pagos ? p.pagos.bancos : '')}</td>
                    <td>${escContable(p.check_factura || '')}</td>
                    <td class="cifra-contable">${dineroMx(p.cant_pago)}</td>
                    <td class="cifra-contable">${dineroMx(saldoDespues)}</td>
                </tr>`;
        }).join('');

        return `
            <div class="tabla-pagos-scroll">
                <table class="tabla-pagos">
                    <thead>
                        <tr>
                            <th>Pago</th>
                            <th>Fecha de pago</th>
                            <th>Modalidad</th>
                            <th>Banco</th>
                            <th>Factura</th>
                            <th class="cifra-contable">Aplicado</th>
                            <th class="cifra-contable">Saldo después</th>
                        </tr>
                    </thead>
                    <tbody>${filas}</tbody>
                </table>
            </div>`;
    }

    async function cargarPagosVenta() {
        contenedor.innerHTML = '<h3>Pagos del pedido</h3><div class="sin-pagos">Cargando pagos...</div>';

        const [resVenta, resPagos] = await Promise.all([
            sb.from('ventas')
                .select('estatus, total_pedido, importe_pagado, check_contable')
                .eq('uuid_ventas', uuid)
                .single(),
            sb.from('detalle_de_pagos')
                .select('registro, id_pago, cant_pago, fecha_pago, modalidad, check_factura, pagos (bancos)')
                .eq('uuid_ventas', uuid)
                .order('fecha_pago', { ascending: true })
                .order('registro', { ascending: true })
        ]);

        if (resVenta.error) {
            aviso('No se pudo cargar el resumen contable: ' + resVenta.error.message);
            return;
        }
        const venta = resVenta.data;

        // Sin permiso de lectura sobre pagos se muestra el resumen, pero no el historial
        const bloquePagos = resPagos.error
            ? `<div class="sin-pagos">No se pudo cargar el historial de pagos: ${escContable(resPagos.error.message)}</div>`
            : tablaHtml(venta, resPagos.data || []);

        const entregado = String(venta.estatus || '').trim().toLowerCase() === 'entregado';
        const puedePagar = entregado && saldoDe(venta) > 0;
        const botonPagar = puedePagar
            ? '<a href="pagos.html" class="btn-pagar">Registrar pago</a>'
            : '';

        contenedor.innerHTML = `
            <div class="encabezado-pagos">
                <h3>Pagos del pedido</h3>
                ${botonPagar}
            </div>
            ${resumenHtml(venta)}
            ${bloquePagos}`;
    }

    setTimeout(() => {
        cargarPagosVenta().catch(err => aviso('Error al cargar los pagos: ' + err.message));
    }, 400);
})();