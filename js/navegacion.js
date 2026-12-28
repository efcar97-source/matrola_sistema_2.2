/* Navegación global de Matrola */
(() => {
  const paginas = [
    { nombre: "Menú principal", archivo: "index.html", icono: "bi-house" },
    { nombre: "Artículos", archivo: "articulos.html", icono: "bi-box" },
    { nombre: "Usuarios", archivo: "usuarios.html", icono: "bi-person-gear" },
    { nombre: "Configuración", archivo: "configuracion.html", icono: "bi-gear" },
    { nombre: "Ventas", archivo: "ventas.html", icono: "bi-cart-check" },
    { nombre: "Precios", archivo: "precios.html", icono: "bi-tag" },
    { nombre: "Clientes", archivo: "clientes.html", icono: "bi-people" },
    { nombre: "Pagos", archivo: "pagos.html", icono: "bi-cash-coin" },
    { nombre: "Panel pedidos", archivo: "panelpedidos.html", icono: "bi-clipboard-data" },
    { nombre: "OV", archivo: "ov.html", icono: "bi-file-earmark-text" },
    { nombre: "Historial pagos", archivo: "historialpagos.html", icono: "bi-receipt" }
  ];

  const archivoActual = location.pathname.split("/").pop() || "";
  const paginaActiva = paginas.find(p => p.archivo === archivoActual);
  const etiqueta = paginaActiva ? paginaActiva.nombre :
    (archivoActual === "nueva_venta.html" || archivoActual === "detalle_venta.html" ? "Ventas" : "Menú");

  const estilos = document.createElement("style");
  estilos.textContent = `
    #matrola-nav { position:relative; z-index:1050; width:100%; background:#fff; border-bottom:1px solid #e5e7eb; box-shadow:0 2px 8px rgba(15,23,42,.06); }
    #matrola-nav .mn-inner { min-height:56px; max-width:1600px; margin:auto; padding:6px 16px; display:flex; align-items:center; gap:16px; }
    #matrola-nav .mn-brand { display:flex; align-items:center; gap:9px; color:#111827; text-decoration:none; font-size:23px; font-weight:700; white-space:nowrap; }
    #matrola-nav .mn-logo { color:#287be8; font-size:27px; line-height:1; }
    #matrola-nav .mn-toggle { border:0; border-radius:9px; background:#6c757d; color:white; padding:9px 13px; font-size:16px; display:flex; align-items:center; gap:7px; cursor:pointer; }
    #matrola-nav .mn-toggle:hover, #matrola-nav .mn-toggle[aria-expanded="true"] { background:#565e64; }
    #matrola-nav .mn-menu { display:none; position:absolute; top:calc(100% + 2px); left:max(16px, calc((100% - 1600px)/2 + 150px)); width:min(270px, calc(100vw - 32px)); padding:6px 0; margin:0; list-style:none; background:#fff; border:1px solid #ced4da; border-radius:12px; box-shadow:0 8px 22px rgba(0,0,0,.14); overflow:hidden; }
    #matrola-nav .mn-menu.mn-open { display:block; }
    #matrola-nav .mn-menu a { display:flex; align-items:center; gap:11px; padding:9px 15px; color:#343a40; text-decoration:none; font-size:16px; }
    #matrola-nav .mn-menu a:hover { background:#eef4fb; }
    #matrola-nav .mn-menu a.mn-active { color:#fff; background:#2f80ed; }
    #matrola-nav .mn-menu .mn-home { border-bottom:1px solid #dee2e6; margin-bottom:4px; padding-bottom:11px; }
    #matrola-nav .mn-menu i { width:20px; text-align:center; font-size:17px; }
    @media(max-width:480px) { #matrola-nav .mn-inner { padding:6px 12px; gap:12px; } #matrola-nav .mn-brand { font-size:21px; } }
  `;
  document.head.appendChild(estilos);

  const nav = document.createElement("header");
  nav.id = "matrola-nav";
  nav.innerHTML = `
    <div class="mn-inner">
      <a class="mn-brand" href="index.html" aria-label="Mi App, menú principal">
        <i class="bi bi-grid-fill mn-logo"></i><span>Mi App</span>
      </a>
      <button class="mn-toggle" type="button" aria-expanded="false" aria-controls="matrola-menu">
        <i class="bi bi-list"></i><span>${etiqueta}</span><i class="bi bi-caret-down-fill" style="font-size:11px"></i>
      </button>
    </div>
    <ul class="mn-menu" id="matrola-menu">
      ${paginas.map((p, i) => `
        <li><a href="${p.archivo}" class="${i === 0 ? "mn-home " : ""}${p.archivo === archivoActual || (p.nombre === "Ventas" && ["nueva_venta.html","detalle_venta.html"].includes(archivoActual)) ? "mn-active" : ""}">
          <i class="bi ${p.icono}"></i><span>${p.nombre}</span>
        </a></li>`).join("")}
    </ul>`;
  document.body.prepend(nav);

  const boton = nav.querySelector(".mn-toggle");
  const menu = nav.querySelector(".mn-menu");
  const cerrar = () => { menu.classList.remove("mn-open"); boton.setAttribute("aria-expanded", "false"); };
  boton.addEventListener("click", () => {
    const abierto = menu.classList.toggle("mn-open");
    boton.setAttribute("aria-expanded", String(abierto));
  });
  document.addEventListener("click", e => { if (!nav.contains(e.target)) cerrar(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") cerrar(); });
})();