/* =====================================================================
   Acciones especiales del Panel pedidos

   Cada acción es un objeto dentro de ACCIONES_ESPECIALES. El panel
   (panelpedidos.js) dibuja un botón por cada acción que esté disponible
   para el pedido y, al hacer clic, llama a su función "ejecutar".

   Para agregar una acción nueva:
     1. Escribe su función (con su propio modal si lo necesita).
     2. Agrega un objeto más al arreglo ACCIONES_ESPECIALES (hay un
        ejemplo comentado al final del arreglo).

   Qué recibe cada acción:
     pedido -> { uuid, folio, fecha, cliente, numCliente, cedis, estatus, asesor, asesorNombre,
                formaPago, contrato, remision, ov, programacion, partidas: [...] }
     ctx    -> { sb, userId, puedeActualizar, alcanceEscritura, recargar(), avisar(texto, tipo) }
   ===================================================================== */

/* ---------- Utilidades propias de este archivo ---------- */

function escAccion(valor) {
    const d = document.createElement('div');
    d.textContent = valor ?? '';
    return d.innerHTML;
}
function normalizarAccion(valor) {
    return String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}
function hoyLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fechaCorta(iso) {
    if (!iso) return '';
    const [y, m, d] = String(iso).split('-');
    return `${d}/${m}/${y}`;
}

/* =====================================================================
   ACCIÓN 1: PROGRAMAR
   Pasa el pedido a estatus "Programado" y guarda fecha de programación,
   viaje, orden, placas, chofer y ayudantes.
   ===================================================================== */

const ESTATUS_PROGRAMADO = 'Programado';
// Estatus desde los cuales ya no tiene sentido programar
const ESTATUS_NO_PROGRAMABLES = ['programado', 'entregado', 'cancelado'];

let progPedido = null;   // pedido que se está programando
let progCtx = null;      // contexto del panel
let progModal = null;    // instancia del modal de Bootstrap
let progLineasOv = [];   // partidas que necesitan OV (solo pedidos Direccionado)
let progOvListo = false; // ya se cargaron las órdenes de venta disponibles

const esDireccionadoPedido = p => normalizarAccion(p.modalidad) === 'direccionado';
const sinOv = v => v === null || v === undefined || Number(v) === 0;   // vacío o 0 = sin OV

function puedeProgramar(pedido, ctx) {
    if (!ctx.puedeActualizar) return false;
    // Con alcance "Cargados" solo se pueden modificar los pedidos propios
    if (ctx.alcanceEscritura !== 'Todos' && pedido.asesor !== ctx.userId) return false;
    if (!pedido.partidas.length) return false;                     // sin carga no hay qué programar
    return !ESTATUS_NO_PROGRAMABLES.includes(normalizarAccion(pedido.estatus));
}

// El modal se crea la primera vez que se usa
function prepararModalProgramar() {
    if (document.getElementById('modal-programar')) return;

    document.body.insertAdjacentHTML('beforeend', `
        <div class="modal fade" id="modal-programar" tabindex="-1" aria-labelledby="modal-programar-titulo" aria-hidden="true">
            <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                <form class="modal-content" id="form-programar" novalidate>
                    <div class="modal-header">
                        <h5 class="modal-title" id="modal-programar-titulo">Programar pedido</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
                    </div>
                    <div class="modal-body">
                        <p class="text-muted small mb-3" id="prog-resumen"></p>

                        <div class="mb-3">
                            <label for="prog-fecha" class="form-label">Fecha de programación</label>
                            <input type="date" id="prog-fecha" class="form-control" required>
                            <div class="invalid-feedback" id="prog-fecha-error">Indica la fecha de programación.</div>
                        </div>
                        <div class="row g-3 mb-3">
                            <div class="col-sm-6">
                                <label for="prog-viaje" class="form-label">Viaje</label>
                                <input type="text" id="prog-viaje" class="form-control" autocomplete="off" required>
                                <div class="invalid-feedback">Escribe el viaje.</div>
                            </div>
                            <div class="col-sm-6">
                                <label for="prog-orden" class="form-label">Orden</label>
                                <input type="text" id="prog-orden" class="form-control" autocomplete="off" required>
                                <div class="invalid-feedback">Escribe la orden.</div>
                            </div>
                        </div>
                        <div class="row g-3 mb-3">
                            <div class="col-sm-6">
                                <label for="prog-placas" class="form-label">Placas</label>
                                <input type="text" id="prog-placas" class="form-control text-uppercase" autocomplete="off" required>
                                <div class="invalid-feedback">Escribe las placas.</div>
                            </div>
                            <div class="col-sm-6">
                                <label for="prog-chofer" class="form-label">Chofer</label>
                                <input type="text" id="prog-chofer" class="form-control" autocomplete="off" required>
                                <div class="invalid-feedback">Escribe el nombre del chofer.</div>
                            </div>
                        </div>
                        <div class="mb-1">
                            <label for="prog-ayudantes" class="form-label">Ayudantes <span class="text-muted">(opcional)</span></label>
                            <input type="text" id="prog-ayudantes" class="form-control" autocomplete="off">
                            <div class="form-text">Si son varios, sepáralos con comas.</div>
                        </div>

                        <div id="prog-ov" class="d-none mt-3"></div>

                        <div id="prog-error" class="alert alert-danger py-2 mt-3 mb-0 d-none" role="alert"></div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
                        <button type="submit" id="prog-guardar" class="btn btn-primary">
                            <span class="spinner-border spinner-border-sm d-none" aria-hidden="true"></span>
                            <span class="texto-btn">Programar pedido</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>`);

    progModal = new bootstrap.Modal(document.getElementById('modal-programar'));
    const form = document.getElementById('form-programar');
    form.addEventListener('input', e => e.target.classList.remove('is-invalid'));
    form.addEventListener('submit', guardarProgramacion);
    document.getElementById('modal-programar').addEventListener('shown.bs.modal', () => {
        document.getElementById('prog-fecha').focus();
    });
}

function abrirProgramar(pedido, ctx) {
    prepararModalProgramar();
    progPedido = pedido;
    progCtx = ctx;

    const form = document.getElementById('form-programar');
    form.reset();
    form.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
    document.getElementById('prog-error').classList.add('d-none');
    document.getElementById('prog-fecha').min = hoyLocal();

    document.getElementById('modal-programar-titulo').textContent = `Programar pedido ${pedido.folio}`;
    document.getElementById('prog-resumen').textContent =
        `${pedido.cliente || 'Sin cliente'} · ${pedido.cedis || 'Sin cedis'} · ` +
        `${pedido.partidas.length} ${pedido.partidas.length === 1 ? 'partida' : 'partidas'}`;

    // Pedidos Direccionado: cada partida debe llevar la OV de su producto
    progOvListo = false;
    progLineasOv = esDireccionadoPedido(pedido) ? pedido.partidas.filter(x => x.idDetalle != null) : [];
    const cajaOv = document.getElementById('prog-ov');
    cajaOv.replaceChildren();
    cajaOv.classList.toggle('d-none', !progLineasOv.length);
    if (progLineasOv.length) cargarOvDireccionados(pedido);

    progModal.show();
}

// OV disponibles de los artículos del pedido (estatus "Disponible"); al programar pasan a "No disponible"
let progOvDisponibles = [];
const COLUMNAS_OV = 'id, clave_de_venta, producto, planta, tipo_de_cemento, cantidad, fecha';

const etiquetaOv = o => [o.clave_de_venta ? `Clave ${o.clave_de_venta}` : '', o.planta, o.tipo_de_cemento,
                         o.cantidad != null ? `Cant. ${o.cantidad}` : '', o.fecha ? fechaCorta(o.fecha) : '']
                        .filter(Boolean).join(' · ');
const opcionesOv = i => progOvDisponibles.filter(o => o.producto === progLineasOv[i].idArticulo);

// La OV escrita en la partida i, si es una de las disponibles de su artículo; si no, null
function ovDePartida(i) {
    const input = document.getElementById(`prog-ov-${i}`);
    const valor = input ? input.value.trim() : '';
    return /^\d+$/.test(valor) ? opcionesOv(i).find(o => String(o.id) === String(Number(valor))) || null : null;
}

function actualizarInfoOv(i) {
    const el = document.getElementById(`prog-ov-info-${i}`);
    const input = document.getElementById(`prog-ov-${i}`);
    if (!el || !input) return;
    const valor = input.value.trim();
    const total = opcionesOv(i).length;
    let clase = 'text-muted', texto;
    if (!total) {
        texto = 'No hay OV disponibles para este artículo.';
    } else if (!valor) {
        texto = `${total} OV disponible${total === 1 ? '' : 's'} para este artículo.`;
    } else {
        const ov = ovDePartida(i);
        if (ov) { clase = 'text-success'; texto = `OV ${ov.id} · ${etiquetaOv(ov)} ✓`; }
        else { clase = 'text-danger'; texto = `La OV ${valor} no está disponible para este artículo.`; }
    }
    el.className = 'small mt-1 ' + clase;
    el.textContent = texto;
}

async function cargarOvDireccionados(pedido) {
    const caja = document.getElementById('prog-ov');
    progOvListo = false;
    caja.innerHTML = '<div class="text-muted small"><span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Cargando OV disponibles...</div>';

    const productos = [...new Set(progLineasOv.map(x => x.idArticulo))];
    let data = null, error = null;
    try {
        ({ data, error } = await progCtx.sb.from('ordenes_de_venta').select(COLUMNAS_OV)
            .in('producto', productos).eq('estatus', 'Disponible').neq('id', 0)   // el id 0 es el marcador "sin OV"
            .order('fecha', { ascending: false }).limit(1000));
    } catch (err) { error = err; }
    if (pedido !== progPedido) return;                    // se cerró el modal o se abrió otro pedido

    if (error) {
        caja.innerHTML = '<div class="alert alert-danger py-2 mb-0">No se pudieron cargar las OV disponibles: ' + escAccion(error.message) + '</div>';
        return;
    }
    progOvDisponibles = data || [];

    caja.innerHTML = '<div class="border rounded p-3 bg-light"><div class="fw-semibold mb-1">Orden de venta de cada producto</div>' +
        '<div class="small text-muted mb-2">Pedido Direccionado: escribe o elige la OV de cada partida. Solo se ofrecen las OV disponibles; ' +
        'al programar el pedido pasan a "No disponible".</div>' +
        progLineasOv.map((l, i) => {
            const opciones = opcionesOv(i);
            const previa = opciones.some(o => String(o.id) === String(l.ovActual)) ? l.ovActual : '';
            return `
            <div class="mb-2">
                <label for="prog-ov-${i}" class="form-label mb-1">${escAccion(l.articulo)} <span class="text-muted">· cant. ${escAccion(numeroPlano(l.cantidad))}</span></label>
                <input type="text" id="prog-ov-${i}" class="form-control" list="prog-ov-lista-${i}" value="${escAccion(previa)}"
                       placeholder="${opciones.length ? 'Escribe o elige la OV...' : 'No hay OV disponibles'}"
                       autocomplete="off" inputmode="numeric" ${opciones.length ? '' : 'disabled'}>
                <datalist id="prog-ov-lista-${i}">
                    ${opciones.map(o => `<option value="${escAccion(o.id)}" label="${escAccion(etiquetaOv(o))}"></option>`).join('')}
                </datalist>
                <div class="invalid-feedback">Elige una OV disponible de este artículo.</div>
                <div class="small mt-1" id="prog-ov-info-${i}"></div>
            </div>`;
        }).join('') + '</div>';
    progOvListo = true;

    progLineasOv.forEach((l, i) => {
        document.getElementById(`prog-ov-${i}`).addEventListener('input', () => actualizarInfoOv(i));
        actualizarInfoOv(i);
    });
}

function mostrarErrorProgramar(texto) {
    const e = document.getElementById('prog-error');
    e.textContent = texto;
    e.classList.remove('d-none');
}

async function guardarProgramacion(e) {
    e.preventDefault();
    document.getElementById('prog-error').classList.add('d-none');

    const campos = {
        fecha: document.getElementById('prog-fecha'),
        viaje: document.getElementById('prog-viaje'),
        orden: document.getElementById('prog-orden'),
        placas: document.getElementById('prog-placas'),
        chofer: document.getElementById('prog-chofer'),
        ayudantes: document.getElementById('prog-ayudantes')
    };

    // Validación visible bajo cada campo
    let valido = true;
    const marcar = (el, malo) => { if (malo) { el.classList.add('is-invalid'); valido = false; } };

    marcar(campos.fecha, !campos.fecha.value);
    if (campos.fecha.value && campos.fecha.value < hoyLocal()) {
        document.getElementById('prog-fecha-error').textContent = 'La fecha no puede ser anterior a hoy.';
        marcar(campos.fecha, true);
    } else {
        document.getElementById('prog-fecha-error').textContent = 'Indica la fecha de programación.';
    }
    ['viaje', 'orden', 'placas', 'chofer'].forEach(k => marcar(campos[k], !campos[k].value.trim()));

    // Pedido Direccionado: todas las partidas con una OV disponible de su artículo
    if (progLineasOv.length) {
        if (!progOvListo) {
            mostrarErrorProgramar('Espera a que carguen las OV disponibles, o revisa el aviso en rojo.');
            valido = false;
        } else {
            progLineasOv.forEach((l, i) => marcar(document.getElementById(`prog-ov-${i}`), !ovDePartida(i)));
            if (progLineasOv.some((l, i) => !ovDePartida(i))) {
                mostrarErrorProgramar('Cada partida necesita una OV disponible de su mismo artículo.');
            }
        }
    }

    if (!valido) {
        const primero = document.querySelector('#form-programar .is-invalid');
        if (primero) primero.focus();
        return;
    }

    const datos = {
        estatus: ESTATUS_PROGRAMADO,
        fecha_programacion: campos.fecha.value,
        viaje: campos.viaje.value.trim(),
        orden: campos.orden.value.trim(),
        placas: campos.placas.value.trim().toUpperCase(),
        chofer: campos.chofer.value.trim(),
        ayudantes: campos.ayudantes.value.trim() || null
    };

    const btn = document.getElementById('prog-guardar');
    const spinner = btn.querySelector('.spinner-border');
    const texto = btn.querySelector('.texto-btn');
    btn.disabled = true;
    spinner.classList.remove('d-none');
    texto.textContent = 'Programando...';

    try {
        // Pedido Direccionado: primero se guarda la OV de cada partida; si falla, el pedido no se programa.
        for (let i = 0; i < progLineasOv.length; i++) {
            const { data: det, error: errDet } = await progCtx.sb.from('detalle_de_ventas')
                .update({ ov_direccionados: Number(document.getElementById(`prog-ov-${i}`).value) })
                .eq('id', progLineasOv[i].idDetalle).select('id');
            if (errDet || !det || !det.length) {
                mostrarErrorProgramar('No se pudo guardar la OV de la partida' +
                    (errDet ? ': ' + (errDet.code === '23503' ? 'esa OV no existe.' : errDet.message)
                            : '. Es posible que no tengas permiso para modificar las partidas.') +
                    ' El pedido no se programó.');
                return;
            }
        }

        // Solo se actualiza si el pedido sigue en el estatus con el que se cargó:
        // evita pisar el cambio de otra persona que lo programó o entregó antes.
        let consulta = progCtx.sb.from('ventas').update(datos).eq('uuid_ventas', progPedido.uuid);
        consulta = progPedido.estatusOriginal == null
            ? consulta.is('estatus', null)
            : consulta.eq('estatus', progPedido.estatusOriginal);

        const { data, error } = await consulta.select('uuid_ventas');

        if (error) {
            mostrarErrorProgramar('No se pudo programar el pedido: ' + error.message);
            return;
        }
        // Una política que bloquea el UPDATE no da error: simplemente no cambia ninguna fila
        if (!data || !data.length) {
            mostrarErrorProgramar(
                'No se programó el pedido. Puede que otra persona lo haya cambiado o que no tengas permiso ' +
                'para modificarlo. Actualiza la lista e inténtalo de nuevo.'
            );
            return;
        }

        progModal.hide();
        progCtx.avisar(`Pedido ${progPedido.folio} programado para el ${fechaCorta(datos.fecha_programacion)}.`);
        progCtx.recargar();

    } catch (err) {
        mostrarErrorProgramar('Error inesperado: ' + err.message);
    } finally {
        btn.disabled = false;
        spinner.classList.add('d-none');
        texto.textContent = 'Programar pedido';
    }
}

/* =====================================================================
   ACCIÓN 2: TICKET (remisión de venta)
   Imprime tres copias en formato de 80 mm: ORIGINAL (con precios e
   importes) y COPIA 1 y COPIA 2 (sin precios).
   ===================================================================== */

// El ticket solo se imprime cuando el pedido está en este estatus
const ESTATUS_CON_TICKET = ['programado'];

// Dirección que se imprime bajo el logo. La clave es el cedis tal como aparece en el pedido.
// Si un cedis no está aquí, el ticket se imprime sin dirección.
const DIRECCION_CEDIS = {
    // 'Puebla': 'Calle y número, colonia, ciudad · Tel. 000 000 0000',
};

const LOGO_TICKET = 'https://i.postimg.cc/k5fKGk2C/ico-mat.png';
const TEXTO_PIE_TICKET = 'ESTA REMISIÓN NO ES UN COMPROBANTE SCAL VALIDO Y NO ES DEDUCIBLE DE IMPUESTOS. SI REQUIERE FACTURA CONTACTE A SU AGENTE DE VENTAS.';

const CSS_TICKET = `
* { margin: 0; padding: 0; box-sizing: border-box; }
@page { size: 80mm auto; margin: 0; }
body { font-family: 'Open Sans', monospace; font-size: 13px; width: 80mm; margin: 0 auto; padding: 2mm; line-height: 1.2; }
.ticket-copy { margin-bottom: 5mm; page-break-after: always; }
.ticket-copy:last-child { page-break-after: avoid; }
.copy-header { text-align: center; font-weight: bold; margin-bottom: 3mm; padding: 2mm; border: 1px solid #000; background-color: #f0f0f0; font-size: 11px; }
.logo-container { text-align: center; margin-bottom: 1mm; padding: 1mm 0; }
.logo { width: 70mm; height: 20mm; object-fit: contain; }
.address { font-size: 8px; text-align: center; margin-top: 1mm; margin-bottom: 1mm; font-weight: bold; }
.header { text-align: center; margin-bottom: 2mm; padding-bottom: 1mm; border-bottom: 1px dashed #000; }
.header h2 { font-size: 12px; margin-bottom: 1mm; font-weight: bold; }
.section { margin-bottom: 2mm; }
.data-row { display: flex; margin-bottom: 1mm; }
.data-label { font-weight: bold; width: 45%; }
.data-value { width: 55%; word-break: break-word; }
table { width: 100%; border-collapse: collapse; margin: 2mm 0; font-size: 12px; }
th, td { border: 0.5px solid #000; padding: 1mm; text-align: left; }
th { font-weight: bold; }
.con-precio { font-size: 10px; }
.num { text-align: right; }
.payment-table { width: 100%; border-collapse: collapse; margin-top: 2mm; }
.payment-table td { border: 1px solid #000; padding: 2mm; height: 8mm; }
.payment-label { font-weight: bold; width: 40%; }
.payment-space { width: 60%; }
.signature-area { margin-top: 3mm; border-top: 1px solid #000; padding-top: 1mm; }
.signature-line { margin-bottom: 4mm; }
.signature-label { font-weight: bold; margin-bottom: 1mm; font-size: 10px; }
.signature-space { height: 8mm; border-bottom: 1px dashed #000; padding-bottom: 13mm; }
.footer { margin-top: 3mm; font-size: 8px; text-align: center; border-top: 1px dashed #000; padding-top: 2mm; }
.divider { border-top: 1px dashed #000; margin: 2mm 0; }
.section-title { font-weight: bold; margin-bottom: 1mm; text-align: center; font-size: 10px; }
@media print { body { width: 80mm; margin: 0; padding: 2mm; } .logo { width: 70mm; height: 20mm; } }
`;

function fechaTicket(valor) {
    if (!valor) return '';
    const d = new Date(valor);
    return isNaN(d) ? String(valor) : d.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
}
const dineroTicket = n => (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const numeroTicket = n => (Number(n) || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 });

function filaTicket(etiqueta, valor) {
    return `<div class="data-row"><div class="data-label">${etiqueta}</div><div class="data-value">${escAccion(valor)}</div></div>`;
}

function copiaTicket(titulo, conPrecio, p) {
    const filas = p.partidas.map(x => `
        <tr>
            <td>${escAccion(x.articulo)}</td>
            <td class="num">${numeroTicket(x.cantidad)}</td>
            <td>${escAccion(x.presentacion || 'Unidad')}</td>
            ${conPrecio ? `<td class="num">${dineroTicket(x.pu)}</td><td class="num">${dineroTicket(x.total)}</td>` : ''}
        </tr>`).join('');
    const total = p.partidas.reduce((s, x) => s + x.total, 0);

    const seccionPrecio = conPrecio ? `
        <div class="section">
            ${filaTicket('TOTAL:', dineroTicket(total))}
            ${filaTicket('FP:', p.formaPago)}
        </div>` : '';

    // Asignación OV: si el pedido trae una OV se imprime; si no, quedan renglones para llenar a mano
    const conOv = p.partidas.filter(x => !sinOv(x.ovActual));
    const filasOv = conOv.length
        ? conOv.map(x => `<tr><td>${escAccion(x.ovActual)}</td><td class="num">${numeroTicket(x.cantidad)}</td></tr>`).join('')
        : p.ov
            ? `<tr><td>${escAccion(p.ov)}</td><td></td></tr>`
            : '<tr><td>&nbsp;</td><td></td></tr><tr><td>&nbsp;</td><td></td></tr>';

    const direccion = DIRECCION_CEDIS[p.cedis]
        ? `<div class="address"><div class="data-value">${escAccion(DIRECCION_CEDIS[p.cedis])}</div></div>` : '';

    const firmas = ['AUTORIZACIÓN COORDINADOR ADMINISTRATIVO: (NOMBRE Y FIRMA)', 'NOMBRE Y FIRMA DEL OPERADOR:',
        'RECIBE: (NOMBRE Y FIRMA)', 'OBSERVACIONES CLIENTES:', 'SELLO:']
        .map(t => `<div class="signature-line"><div class="signature-label">${t}</div><div class="signature-space"></div></div>`).join('');

    return `
    <div class="ticket-copy">
        <div class="copy-header">${titulo}</div>
        <div class="logo-container">
            <img src="${LOGO_TICKET}" alt="Logo" class="logo" onerror="this.style.display='none'">
            ${direccion}
        </div>
        <div class="header"><h2>REMISIÓN DE VENTA</h2></div>

        <div class="section">
            ${filaTicket('PEDIDO:', p.folio)}
            ${filaTicket('DATE&amp;TME:', fechaTicket(p.fecha))}
        </div>
        <div class="section">
            ${filaTicket('# CLIENTE:', p.numCliente)}
            ${filaTicket('NOM CLIENTE:', p.cliente)}
            ${filaTicket('# CREDITO:', p.contrato)}
            ${filaTicket('REMISIÓN:', p.remision)}
        </div>

        <div class="section">
            <table class="${conPrecio ? 'con-precio' : ''}">
                <thead><tr><th>PRODUCTO</th><th>CANT</th><th>UNIDAD</th>${conPrecio ? '<th>P.U.</th><th>IMPORTE</th>' : ''}</tr></thead>
                <tbody>${filas}</tbody>
            </table>
        </div>
        ${seccionPrecio}

        <div class="section">
            ${filaTicket('ASESOR:', p.asesorNombre)}
            ${filaTicket('CEDIS:', p.cedis)}
        </div>

        <div class="section">
            <div class="section-title">ASIGNACIÓN OV</div>
            <table>
                <thead><tr><th>Orden de Venta</th><th>Cantidad</th></tr></thead>
                <tbody>${filasOv}</tbody>
            </table>
        </div>

        <div class="signature-area">${firmas}</div>
        <div class="divider"></div>

        <div class="section">
            <div class="section-title">INFORMACIÓN DE PAGO</div>
            <table class="payment-table">
                <tr><td class="payment-label">EFECTIVO</td><td class="payment-space"></td></tr>
                <tr><td class="payment-label">TRANSFERENCIA</td><td class="payment-space"></td></tr>
                <tr><td class="payment-label">DEPÓSITO</td><td class="payment-space"></td></tr>
            </table>
        </div>

        <div class="footer"><p>${TEXTO_PIE_TICKET}</p></div>
    </div>`;
}

function htmlTicket(p) {
    return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Remisión ${escAccion(p.folio)}</title>
<style>${CSS_TICKET}</style></head>
<body>
${copiaTicket('ORIGINAL', true, p)}
${copiaTicket('COPIA 1', false, p)}
${copiaTicket('COPIA 2', false, p)}
</body></html>`;
}

// Se imprime desde un marco oculto: no abre ventanas emergentes y el panel sigue donde estaba
function imprimirTicket(pedido) {
    const anterior = document.getElementById('marco-ticket');
    if (anterior) anterior.remove();

    const marco = document.createElement('iframe');
    marco.id = 'marco-ticket';
    marco.setAttribute('aria-hidden', 'true');
    marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(marco);

    const doc = marco.contentDocument;
    doc.open();
    doc.write(htmlTicket(pedido));
    doc.close();

    let impreso = false;
    const lanzar = () => {
        if (impreso) return;
        impreso = true;
        marco.contentWindow.focus();
        marco.contentWindow.print();
    };

    // Se espera al logo; si tarda o falla, se imprime igual
    const pendientes = [...doc.images].filter(i => !i.complete);
    if (!pendientes.length) { setTimeout(lanzar, 150); return; }
    let faltan = pendientes.length;
    const fin = () => { if (--faltan === 0) lanzar(); };
    pendientes.forEach(i => { i.addEventListener('load', fin); i.addEventListener('error', fin); });
    setTimeout(lanzar, 2500);
}

/* =====================================================================
   ACCIONES 3 Y 4: CANCELAR y REGISTRAR ENTREGA
   Las dos actualizan el pedido con la misma protección que Programar:
   solo si el pedido sigue en el estatus con el que se cargó.
   ===================================================================== */

const ESTATUS_CANCELADO = 'Cancelado';
const ESTATUS_ENTREGADO = 'Entregado';
// Solo se cancela desde estos estatus (un pedido entregado o ya cancelado no se cancela)
const ESTATUS_CANCELABLES = ['creando', 'en transito', 'programado'];
// Artículo cuya cantidad debe confirmarse al registrar la entrega (coincidencia exacta del código)
const ARTICULO_CONFIRMAR_CANTIDAD = 'CEMCPC4010';

// Misma regla de escritura que Programar: permiso de actualizar y, con alcance "Cargados", pedido propio
function puedeModificarPedido(pedido, ctx) {
    if (!ctx.puedeActualizar) return false;
    return ctx.alcanceEscritura === 'Todos' || pedido.asesor === ctx.userId;
}

const sinEspacios = v => v === null || v === undefined || String(v).trim() === '';
const numeroPlano = n => String(Number(n));
const dineroAccion = n => (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
// Mismo cálculo que al crear la venta: cantidad × factor de presentación × precio unitario
const totalPartida = (cantidad, factor, pu) => Math.round((Number(cantidad) * (Number(factor) || 1) * Number(pu) + Number.EPSILON) * 100) / 100;

// Actualiza el pedido solo si conserva el estatus original; devuelve { ok, mensaje }
async function actualizarPedido(ctx, pedido, datos) {
    let consulta = ctx.sb.from('ventas').update(datos).eq('uuid_ventas', pedido.uuid);
    consulta = pedido.estatusOriginal == null
        ? consulta.is('estatus', null)
        : consulta.eq('estatus', pedido.estatusOriginal);
    const { data, error } = await consulta.select('uuid_ventas');
    if (error) return { ok: false, mensaje: 'No se pudo actualizar el pedido: ' + error.message };
    // Una política que bloquea el UPDATE no da error: simplemente no cambia ninguna fila
    if (!data || !data.length) {
        return { ok: false, mensaje: 'No se actualizó el pedido. Puede que otra persona lo haya cambiado o que no tengas permiso. ' +
                                     'Actualiza la lista e inténtalo de nuevo.' };
    }
    return { ok: true };
}

function marcarOcupado(btn, ocupado, textoOcupado, textoNormal) {
    btn.disabled = ocupado;
    btn.querySelector('.spinner-border').classList.toggle('d-none', !ocupado);
    btn.querySelector('.texto-btn').textContent = ocupado ? textoOcupado : textoNormal;
}

/* ---------- CANCELAR ---------- */

let cancPedido = null, cancCtx = null, cancModal = null;

function prepararModalCancelar() {
    if (document.getElementById('modal-cancelar')) return;
    document.body.insertAdjacentHTML('beforeend', `
        <div class="modal fade" id="modal-cancelar" tabindex="-1" aria-labelledby="canc-titulo" aria-hidden="true">
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title" id="canc-titulo">Cancelar pedido</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
                    </div>
                    <div class="modal-body">
                        <p class="mb-2" id="canc-resumen"></p>
                        <div class="alert alert-warning py-2 small mb-0">
                            El pedido pasará a <b>Cancelado</b> y se pondrá la fecha de hoy en entrega, programación y entrega real.
                            Viaje, orden, placas, chofer, ayudantes y remisión que estén vacíos se llenarán con
                            "Cancelado"; los que ya tengan valor se conservan. Esta acción no se deshace desde el panel.
                        </div>
                        <div id="canc-error" class="alert alert-danger py-2 mt-3 mb-0 d-none" role="alert"></div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Volver</button>
                        <button type="button" id="canc-confirmar" class="btn btn-danger">
                            <span class="spinner-border spinner-border-sm d-none" aria-hidden="true"></span>
                            <span class="texto-btn">Cancelar pedido</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>`);
    cancModal = new bootstrap.Modal(document.getElementById('modal-cancelar'));
    document.getElementById('canc-confirmar').addEventListener('click', confirmarCancelacion);
}

function abrirCancelar(pedido, ctx) {
    prepararModalCancelar();
    cancPedido = pedido;
    cancCtx = ctx;
    document.getElementById('canc-error').classList.add('d-none');
    document.getElementById('canc-titulo').textContent = `Cancelar pedido ${pedido.folio}`;
    document.getElementById('canc-resumen').textContent =
        `${pedido.cliente || 'Sin cliente'} · ${pedido.cedis || 'Sin cedis'} · estatus actual: ${pedido.estatus || 'sin estatus'}`;
    cancModal.show();
}

async function confirmarCancelacion() {
    const p = cancPedido, hoy = hoyLocal(), g = p.programacion;
    const relleno = v => sinEspacios(v) ? ESTATUS_CANCELADO : v;   // lo vacío se llena; lo que ya tiene valor se conserva

    const datos = {
        estatus: ESTATUS_CANCELADO,
        fecha_entrega: hoy,
        fecha_programacion: hoy,
        fecha_entrega_real: hoy,
        viaje: relleno(g.viaje),
        orden: relleno(g.orden),
        placas: relleno(g.placas),
        chofer: relleno(g.chofer),
        ayudantes: relleno(g.ayudantes),
        remision: relleno(p.remision)
    };

    const btn = document.getElementById('canc-confirmar');
    marcarOcupado(btn, true, 'Cancelando...', 'Cancelar pedido');
    try {
        const r = await actualizarPedido(cancCtx, p, datos);
        if (!r.ok) {
            const e = document.getElementById('canc-error');
            e.textContent = r.mensaje;
            e.classList.remove('d-none');
            return;
        }
        cancModal.hide();
        cancCtx.avisar(`Pedido ${p.folio} cancelado.`, 'secondary');
        cancCtx.recargar();
    } catch (err) {
        const e = document.getElementById('canc-error');
        e.textContent = 'Error inesperado: ' + err.message;
        e.classList.remove('d-none');
    } finally {
        marcarOcupado(btn, false, '', 'Cancelar pedido');
    }
}

/* ---------- REGISTRAR ENTREGA ---------- */

let entPedido = null, entCtx = null, entModal = null, entLineas = [];

function prepararModalEntrega() {
    if (document.getElementById('modal-entrega')) return;
    document.body.insertAdjacentHTML('beforeend', `
        <div class="modal fade" id="modal-entrega" tabindex="-1" aria-labelledby="ent-titulo" aria-hidden="true">
            <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                <form class="modal-content" id="form-entrega" novalidate>
                    <div class="modal-header">
                        <h5 class="modal-title" id="ent-titulo">Registrar entrega</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
                    </div>
                    <div class="modal-body">
                        <p class="text-muted small mb-3" id="ent-resumen"></p>
                        <div class="mb-3">
                            <label for="ent-fecha" class="form-label">Fecha de entrega real</label>
                            <input type="date" id="ent-fecha" class="form-control" required>
                            <div class="form-text" id="ent-fecha-ayuda"></div>
                            <div class="invalid-feedback" id="ent-fecha-error"></div>
                        </div>
                        <div id="ent-confirmar" class="d-none"></div>
                        <div id="ent-error" class="alert alert-danger py-2 mt-3 mb-0 d-none" role="alert"></div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
                        <button type="submit" id="ent-guardar" class="btn btn-success">
                            <span class="spinner-border spinner-border-sm d-none" aria-hidden="true"></span>
                            <span class="texto-btn">Registrar entrega</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>`);
    entModal = new bootstrap.Modal(document.getElementById('modal-entrega'));
    const form = document.getElementById('form-entrega');
    form.addEventListener('input', e => e.target.classList.remove('is-invalid'));
    form.addEventListener('submit', guardarEntrega);
}

function abrirEntrega(pedido, ctx) {
    prepararModalEntrega();
    entPedido = pedido;
    entCtx = ctx;

    document.getElementById('form-entrega').reset();
    document.querySelectorAll('#form-entrega .is-invalid').forEach(el => el.classList.remove('is-invalid'));
    document.getElementById('ent-error').classList.add('d-none');
    document.getElementById('ent-titulo').textContent = `Registrar entrega · pedido ${pedido.folio}`;
    document.getElementById('ent-resumen').textContent = `${pedido.cliente || 'Sin cliente'} · ${pedido.cedis || 'Sin cedis'}`;

    const prog = pedido.programacion.fecha;
    const fecha = document.getElementById('ent-fecha');
    if (prog) fecha.min = prog; else fecha.removeAttribute('min');
    fecha.max = hoyLocal();
    document.getElementById('ent-fecha-ayuda').textContent = prog
        ? `Debe ser igual o posterior a la fecha de programación (${fechaCorta(prog)}) y no futura.`
        : 'No puede ser una fecha futura.';

    // Direccionado: se confirma la cantidad de TODAS las partidas con detalle.
    // Cedis (u otra modalidad): solo el artículo CEMCPC4010 (código exacto, no parecido).
    const esDireccionado = esDireccionadoPedido(pedido);
    entLineas = pedido.partidas.filter(x =>
        x.idDetalle != null &&
        (esDireccionado || x.idArticulo === ARTICULO_CONFIRMAR_CANTIDAD)
    );

    const caja = document.getElementById('ent-confirmar');
    if (!entLineas.length) {
        caja.classList.add('d-none');
        caja.replaceChildren();
    } else {
        caja.classList.remove('d-none');
        caja.innerHTML = '<div class="border rounded p-3 bg-light"><div class="fw-semibold mb-1">Confirma la cantidad</div>' +
            '<div class="small text-muted mb-2">' +
            (esDireccionado
                ? 'Pedido Direccionado: escribe la cantidad realmente entregada de cada partida. Se actualizarán la cantidad y el total de la partida, y con ellos el total del pedido.'
                : 'Este pedido incluye ' + escAccion(ARTICULO_CONFIRMAR_CANTIDAD) +
                  '. Escribe la cantidad realmente entregada: se actualizarán la cantidad y el total de la partida, y con ellos el total del pedido.') +
            '</div>' +
            entLineas.map((l, i) => `
                <div class="mb-2">
                    <label for="ent-cant-${i}" class="form-label mb-1">${escAccion(l.articulo)}</label>
                    <div class="small text-muted mb-1">Cantidad previa: <b>${escAccion(numeroPlano(l.cantidad))}</b>
                        ${l.presentacion ? '(' + escAccion(l.presentacion) + ')' : ''}</div>
                    <input type="number" id="ent-cant-${i}" class="form-control" step="any" min="0" inputmode="decimal"
                           placeholder="Cantidad confirmada">
                    <div class="invalid-feedback">Escribe una cantidad mayor a cero.</div>
                    <div class="small text-muted mt-1" id="ent-total-${i}">Total actual de la partida: ${escAccion(dineroAccion(l.total))}</div>
                </div>`).join('') + '</div>';

        // Vista previa del nuevo total mientras se escribe la cantidad
        entLineas.forEach((l, i) => {
            document.getElementById(`ent-cant-${i}`).addEventListener('input', e => {
                const n = Number(e.target.value);
                document.getElementById(`ent-total-${i}`).textContent = (e.target.value !== '' && n > 0)
                    ? `Nuevo total de la partida: ${dineroAccion(totalPartida(n, l.factor, l.pu))} (antes ${dineroAccion(l.total)})`
                    : `Total actual de la partida: ${dineroAccion(l.total)}`;
            });
        });
    }
    entModal.show();
}

function errorEntrega(texto) {
    const e = document.getElementById('ent-error');
    e.textContent = texto;
    e.classList.remove('d-none');
}

async function guardarEntrega(ev) {
    ev.preventDefault();
    document.getElementById('ent-error').classList.add('d-none');

    // ---- Validación ----
    let valido = true;
    const fechaEl = document.getElementById('ent-fecha');
    const fecha = fechaEl.value;
    const prog = entPedido.programacion.fecha;
    let msgFecha = '';
    if (!fecha) msgFecha = 'Indica la fecha de entrega.';
    else if (prog && fecha < prog) msgFecha = `La fecha no puede ser anterior a la programación (${fechaCorta(prog)}).`;
    else if (fecha > hoyLocal()) msgFecha = 'La fecha no puede ser futura.';
    if (msgFecha) {
        document.getElementById('ent-fecha-error').textContent = msgFecha;
        fechaEl.classList.add('is-invalid');
        valido = false;
    }

    const confirmadas = entLineas.map((l, i) => {
        const el = document.getElementById(`ent-cant-${i}`);
        const n = Number(el.value);
        if (el.value === '' || !isFinite(n) || n <= 0) { el.classList.add('is-invalid'); valido = false; }
        return n;
    });
    if (!valido) {
        document.querySelector('#form-entrega .is-invalid').focus();
        return;
    }

    const btn = document.getElementById('ent-guardar');
    marcarOcupado(btn, true, 'Registrando...', 'Registrar entrega');
    try {
        // 1) Partidas confirmadas: cantidad, total y leyenda. El total del pedido (ventas.total_pedido) lo
        //    recalcula la base de datos sola al cambiar la partida. Se hace primero: si falla, el pedido no cambia.
        //    Solo se actualiza si la cantidad sigue siendo la que se mostró (evita pisar un cambio ajeno).
        for (let i = 0; i < entLineas.length; i++) {
            const l = entLineas[i];
            const leyenda = `cambio de ${numeroPlano(l.cantidad)} a ${numeroPlano(confirmadas[i])}`;
            const { data, error } = await entCtx.sb.from('detalle_de_ventas')
                .update({
                    cantidad: confirmadas[i],
                    total_partida: totalPartida(confirmadas[i], l.factor, l.pu),
                    confirmacion_cant: leyenda
                })
                .eq('id', l.idDetalle)
                .eq('cantidad', l.cantidad)
                .select('id');
            if (error || !data || !data.length) {
                errorEntrega('No se pudo actualizar la cantidad de la partida' +
                    (error ? ': ' + error.message
                           : '. Puede que alguien la haya cambiado o que no tengas permiso para modificar las partidas. Actualiza la lista e inténtalo de nuevo.') +
                    ' El pedido no se marcó como entregado.');
                return;
            }
        }

        // 2) El pedido
        const datos = { estatus: ESTATUS_ENTREGADO, fecha_entrega_real: fecha };
        const nombre = String(entPedido.cliente || '').trim();
        if (nombre && nombre !== 'Sin cliente') datos.nombre_cliente = nombre;

        const r = await actualizarPedido(entCtx, entPedido, datos);
        if (!r.ok) { errorEntrega(r.mensaje); return; }

        entModal.hide();
        entCtx.avisar(`Entrega del pedido ${entPedido.folio} registrada (${fechaCorta(fecha)}).`);
        entCtx.recargar();
    } catch (err) {
        errorEntrega('Error inesperado: ' + err.message);
    } finally {
        marcarOcupado(btn, false, '', 'Registrar entrega');
    }
}

/* =====================================================================
   LISTA DE ACCIONES (el panel dibuja un botón por cada una disponible)
   ===================================================================== */

const ACCIONES_ESPECIALES = [
    {
        id: 'programar',
        etiqueta: 'Programar',
        icono: 'bi-calendar-check',
        clase: 'btn-primary',
        disponible: (pedido, ctx) => puedeProgramar(pedido, ctx),
        ejecutar: (pedido, ctx) => abrirProgramar(pedido, ctx)
    },
    {
        id: 'entregar',
        etiqueta: 'Registrar entrega',
        icono: 'bi-box-seam',
        clase: 'btn-success',
        // Solo pedidos Programados (de ahí sale la fecha mínima de entrega)
        disponible: (pedido, ctx) => puedeModificarPedido(pedido, ctx) &&
            normalizarAccion(pedido.estatus) === 'programado',
        ejecutar: (pedido, ctx) => abrirEntrega(pedido, ctx)
    },
    {
        id: 'ticket',
        etiqueta: 'Ticket',
        icono: 'bi-printer',
        clase: 'btn-outline-secondary',
        // Solo imprimir: no requiere permiso de escritura, basta con poder ver el pedido
        disponible: (pedido) => pedido.partidas.length > 0 &&
            ESTATUS_CON_TICKET.includes(normalizarAccion(pedido.estatus)),
        ejecutar: (pedido) => imprimirTicket(pedido)
    },
    {
        id: 'cancelar',
        etiqueta: 'Cancelar',
        icono: 'bi-x-circle',
        clase: 'btn-outline-danger',
        disponible: (pedido, ctx) => puedeModificarPedido(pedido, ctx) &&
            ESTATUS_CANCELABLES.includes(normalizarAccion(pedido.estatus)),
        ejecutar: (pedido, ctx) => abrirCancelar(pedido, ctx)
    }

    // ----- SEGUNDA ACCIÓN: quita los comentarios y completa los datos -----
    // ,{
    //     id: 'segunda_accion',
    //     etiqueta: 'Nombre del botón',
    //     icono: 'bi-truck',
    //     clase: 'btn-outline-secondary',
    //     disponible: (pedido, ctx) => false,   // cuándo se muestra el botón
    //     ejecutar: (pedido, ctx) => { }        // qué hace al pulsarlo
    // }
];