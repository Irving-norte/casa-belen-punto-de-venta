/**
 * Cerería Casa Belén — Punto de venta
 * Apps Script de la hoja de inventario (fase 2).
 *
 *  - Menú «Casa Belén» en la hoja: preparar la hoja, registrar entradas y
 *    conteos, revisar productos y vincular la tablet.
 *  - Aplicación web (doPost): recibe de la tablet ventas, pagos, gastos y
 *    cortes, y le regresa el catálogo (pestaña Productos) y las existencias.
 *  - Reporte por correo: cuando llega un corte (y todas sus ventas), manda
 *    el reporte a la cuenta dueña de la hoja. La tablet puede reenviarlo.
 *
 * Este archivo vive en el repo Irving-norte/casa-belen-punto-de-venta
 * (carpeta apps-script/). No lo edites en la hoja: cámbialo en el repo y
 * vuelve a pegarlo, para que los dos nunca se separen. Instalación:
 * apps-script/README.md.
 *
 * Reglas:
 *  - Las existencias nunca se escriben a mano: son la suma de la pestaña
 *    Movimientos (ventas restan; entradas y conteos se registran con el menú).
 *    Si alguien escribe encima de la columna Existencia, el script vuelve a
 *    poner la fórmula en la siguiente sincronización.
 *  - Todo lo que sube la tablet lleva un ID: si llega dos veces, no se duplica.
 *  - El dinero llega en centavos (enteros) y se escribe en pesos.
 *  - Las ceras se llevan por peso (kg o g, la Unidad de Existencias). Lo que
 *    descuenta cada presentación se convierte solo a esa unidad, y si alguien
 *    cambia la Unidad de g a kg (o al revés), lo que ya había se convierte.
 */

var VERSION_PROTOCOLO = 1;
/**
 * Qué versión del script contesta. Abrir la URL /exec en el navegador la
 * muestra: si no es la que se acaba de pegar, falta publicar una Nueva
 * versión en la implementación que usa la tablet. Cámbiala en cada cambio.
 */
var REVISION_SCRIPT = '2026-12-01 · ceras en kg';

var URL_APP = {
  produccion: 'https://irving-norte.github.io/casa-belen-punto-de-venta/',
  qa: 'https://irving-norte.github.io/casa-belen-punto-de-venta-qa/',
};

var ZONA_HORARIA = 'America/Mexico_City';
var CONFIGURACION_REGIONAL = 'es_MX';
var FORMATO_DINERO = '$#,##0.00';
var FORMATO_FECHA = 'dd/mm/yyyy hh:mm';
var UNIDAD_POR_DEFECTO = 'pieza';
/** Unidades de peso que la hoja sabe convertir, en gramos. */
var GRAMOS_POR = { g: 1, kg: 1000 };
/**
 * En artículos por peso, «Descuenta» sin unidad va en gramos (1 kg = 1000).
 * Menos de esto seguramente son kilos escritos sin unidad: se pide aclararlo.
 */
var DESCUENTA_MINIMA_EN_GRAMOS = 10;
var FRACCIONES = { '½': 0.5, '¼': 0.25, '¾': 0.75 };

/** Propiedades del script (no visibles en la hoja compartida). */
var PROP = {
  entorno: 'ENTORNO',
  clave: 'CLAVE_TABLET',
  urlScript: 'URL_SCRIPT',
  ultimaSincronizacion: 'ULTIMA_SINCRONIZACION',
};

var TABLAS = {
  productos: {
    nombre: 'Productos',
    columnas: ['ID', 'Categoría', 'Nombre', 'Precio General', 'Precio Alumno', 'Precio mínimo',
      'Precio máximo', 'Variantes', 'Artículo', 'Descuenta', 'Activo'],
  },
  categorias: { nombre: 'Categorías', columnas: ['ID', 'Nombre'] },
  existencias: {
    nombre: 'Existencias',
    columnas: ['Clave', 'Artículo', 'Variante', 'Unidad', 'Existencia', 'Mínimo', 'Estado',
      'Entrada', 'Conteo', 'Nota'],
  },
  movimientos: {
    nombre: 'Movimientos',
    columnas: ['ID', 'Fecha', 'Tipo', 'Clave', 'Artículo', 'Variante', 'Cantidad', 'Unidad',
      'Referencia', 'Nota'],
  },
  ventas: {
    nombre: 'Ventas',
    columnas: ['ID', 'Folio', 'Fecha', 'Caja', 'Cliente', 'Piezas', 'Total', 'Efectivo', 'Tarjeta',
      'Transferencia', 'Cambio', 'Subida'],
  },
  detalle: {
    nombre: 'Detalle de ventas',
    columnas: ['Venta', 'Folio', 'Fecha', 'Producto ID', 'Producto', 'Categoría', 'Variante',
      'Cantidad', 'Precio unitario', 'Subtotal', 'Cliente', 'Precio capturado', 'Fuera de rango'],
  },
  pagos: { nombre: 'Pagos', columnas: ['Venta', 'Folio', 'Fecha', 'Forma', 'Monto', 'Referencia'] },
  gastos: {
    nombre: 'Gastos',
    columnas: ['ID', 'Fecha', 'Caja', 'Concepto', 'Monto', 'Nota', 'Subido'],
  },
  cortes: {
    nombre: 'Cortes',
    columnas: ['Caja', 'Apertura', 'Cierre', 'Fondo inicial', 'Ventas', 'Efectivo', 'Tarjeta',
      'Transferencia', 'Total vendido', 'Gastos', 'Efectivo esperado', 'Efectivo contado',
      'Diferencia', 'Subido', 'Reporte enviado'],
  },
};

/**
 * Columna «Reporte enviado» de Cortes (base 0): la fecha en que se mandó el
 * reporte, «Pendiente» mientras faltan ventas por llegar, o «No se envió: …»
 * si el correo falló. Vacía en los cortes de antes del reporte por correo
 * (esos nunca se mandan solos).
 */
var COLUMNA_REPORTE = 14;
var REPORTE_PENDIENTE = 'Pendiente';
var REPORTE_FALLO = 'No se envió: ';

/** Orden de las pestañas en la hoja. */
var ORDEN_TABLAS = ['productos', 'categorias', 'existencias', 'movimientos', 'ventas', 'detalle',
  'pagos', 'gastos', 'cortes'];

/** Pestañas que solo escribe la tablet o el menú: se protegen con advertencia. */
var TABLAS_AUTOMATICAS = ['movimientos', 'ventas', 'detalle', 'pagos', 'gastos', 'cortes'];

var FORMAS_PAGO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
var TIPOS_CLIENTE = { general: 'General', alumno: 'Alumno' };

// ===========================================================================
// Menú
// ===========================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Casa Belén')
    .addItem('Registrar entradas y conteos', 'menuRegistrarEntradasYConteos')
    .addItem('Revisar productos', 'menuRevisarProductos')
    .addItem('Enviar reporte del último corte', 'menuEnviarReporte')
    .addSeparator()
    .addItem('Vincular tablet', 'menuVincularTablet')
    .addItem('Cambiar clave de la tablet', 'menuCambiarClave')
    .addItem('Cambiar dirección del script', 'menuCambiarUrlScript')
    .addSeparator()
    .addItem('Preparar hoja', 'menuPrepararHoja')
    .addToUi();
}

function menuPrepararHoja() {
  var ui = SpreadsheetApp.getUi();
  var entorno = entornoDeLaHoja();
  if (!entorno) {
    var respuesta = ui.alert(
      '¿Esta es la hoja de PRUEBAS (QA)?',
      'Responde «Sí» solo si esta hoja es para pruebas. La hoja real de la tienda es «No».\n\n' +
        'Esto no se puede cambiar después: la tablet de la tienda solo sincroniza con la hoja real.',
      ui.ButtonSet.YES_NO_CANCEL,
    );
    if (respuesta === ui.Button.CANCEL || respuesta === ui.Button.CLOSE) return;
    entorno = respuesta === ui.Button.YES ? 'qa' : 'produccion';
  }
  var resumen = prepararHoja(entorno);
  ui.alert(
    'Hoja lista' + (entorno === 'qa' ? ' (PRUEBAS)' : ''),
    resumen.categorias + ' categorías, ' + resumen.productos + ' productos y ' +
      resumen.existencias + ' renglones de existencias.\n\n' +
      (resumen.errores.length ? 'Hay ' + resumen.errores.length +
        ' productos con errores: usa «Revisar productos».\n\n' : '') +
      'Siguiente paso: Implementar → Nueva implementación → Aplicación web, y luego ' +
      'Casa Belén → Vincular tablet.',
    ui.ButtonSet.OK,
  );
}

function menuRegistrarEntradasYConteos() {
  var ui = SpreadsheetApp.getUi();
  if (!entornoDeLaHoja()) return ui.alert('Primero usa Casa Belén → Preparar hoja.');
  var aviso = avisoDeConteo(new Date());
  if (aviso && ui.alert('Registrar conteos', aviso, ui.ButtonSet.YES_NO) !== ui.Button.YES) {
    return ui.alert('No se registró nada. Lo capturado sigue en la hoja.');
  }
  var r = registrarEntradasYConteos();
  var partes = [];
  partes.push(r.entradas + (r.entradas === 1 ? ' entrada registrada' : ' entradas registradas'));
  partes.push(r.ajustes + (r.ajustes === 1 ? ' conteo con diferencia' : ' conteos con diferencia') +
    ' (se registró el ajuste)');
  if (r.sinDiferencia) partes.push(r.sinDiferencia + ' conteos sin diferencia');
  if (r.convertidas) {
    partes.push(r.convertidas + (r.convertidas === 1 ? ' renglón cambió' : ' renglones cambiaron') +
      ' de unidad (g ↔ kg): lo que había y su Mínimo se convirtieron');
  }
  var texto = partes.join('\n');
  if (r.errores.length) {
    texto += '\n\nNo se registraron (se quedaron en la hoja):\n' + r.errores.map(function (e) {
      return '• Renglón ' + e.fila + ': ' + e.mensaje;
    }).join('\n');
  }
  ui.alert('Entradas y conteos', texto, ui.ButtonSet.OK);
}

function menuRevisarProductos() {
  var ui = SpreadsheetApp.getUi();
  if (!entornoDeLaHoja()) return ui.alert('Primero usa Casa Belén → Preparar hoja.');
  var catalogo = construirCatalogo();
  if (!catalogo.errores.length) {
    return ui.alert('Productos', 'Todo bien: ' + catalogo.productos.length +
      ' productos activos se mandan a la tablet.', ui.ButtonSet.OK);
  }
  ui.alert('Productos con errores (no llegan a la tablet)', catalogo.errores.map(function (e) {
    return '• ' + e.pestana + ', renglón ' + e.fila + ': ' + e.mensaje;
  }).join('\n'), ui.ButtonSet.OK);
}

/**
 * Manda (otra vez) el reporte del corte más reciente de la pestaña Cortes.
 * Después de pegar una versión nueva del script, usarlo una vez es lo que
 * pide a Google el permiso de enviar correos.
 */
function menuEnviarReporte() {
  var ui = SpreadsheetApp.getUi();
  if (!entornoDeLaHoja()) return ui.alert('Primero usa Casa Belén → Preparar hoja.');
  // Si falta algún permiso (p. ej. enviar correo, o porque se desmarcó en la
  // pantalla de Google), termina aquí y Google vuelve a pedirlo.
  if (typeof ScriptApp.requireAllScopes === 'function') ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  var r = conCandado(function () { return reenviarReporte(''); });
  if (!r.ok) return ui.alert('Reporte', r.mensaje, ui.ButtonSet.OK);
  ui.alert('Reporte enviado', 'Se envió el reporte del corte ' + r.periodo + ' a ' + r.para + '.', ui.ButtonSet.OK);
}

/**
 * Para ejecutarla desde el editor de Apps Script (arriba: elegir
 * «autorizarPermisos» → Ejecutar) si el correo dice que falta un permiso.
 * Google ya deja autorizar un script por casillas y, si una quedó sin marcar,
 * no la vuelve a preguntar solo: esto se lo pide. Marcar todos los permisos.
 */
function autorizarPermisos() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  console.log('Permisos completos. El reporte se manda a ' + correoDelDueno());
}

function menuVincularTablet() {
  var ui = SpreadsheetApp.getUi();
  var entorno = entornoDeLaHoja();
  if (!entorno) return ui.alert('Primero usa Casa Belén → Preparar hoja.');

  var url = urlDelScript();
  if (!url) {
    url = pedirUrlScript();
    if (!url) return;
  }
  var enlace = enlaceDeVinculacion(entorno, url, claveDeLaTablet(true));
  var html = HtmlService.createHtmlOutput(htmlVinculacion(entorno, enlace)).setWidth(560).setHeight(380);
  ui.showModalDialog(html, 'Vincular tablet' + (entorno === 'qa' ? ' (PRUEBAS)' : ''));
}

function menuCambiarClave() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.alert(
    '¿Cambiar la clave de la tablet?',
    'La tablet dejará de sincronizar hasta que la vuelvas a vincular con el enlace nuevo ' +
      '(Casa Belén → Vincular tablet). Úsalo si el enlace se compartió por error.',
    ui.ButtonSet.YES_NO,
  );
  if (r !== ui.Button.YES) return;
  PropertiesService.getScriptProperties().setProperty(PROP.clave, nuevaClave());
  ui.alert('Clave cambiada. Ahora usa Casa Belén → Vincular tablet.');
}

function menuCambiarUrlScript() {
  if (pedirUrlScript()) SpreadsheetApp.getUi().alert('Dirección guardada.');
}

function pedirUrlScript() {
  var ui = SpreadsheetApp.getUi();
  var actual = PropertiesService.getScriptProperties().getProperty(PROP.urlScript);
  var r = ui.prompt(
    'Dirección de la aplicación web',
    (actual ? 'La que usa la tablet ahora:\n' + actual + '\n\nPara dejarla igual, toca Cancelar. ' : '') +
      'Pégala desde Implementar → Administrar implementaciones (termina en /exec).',
    ui.ButtonSet.OK_CANCEL,
  );
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  var url = String(r.getResponseText()).trim();
  if (!esUrlScript(url)) {
    ui.alert('Esa dirección no parece de una aplicación web de Apps Script (debe terminar en /exec).');
    return null;
  }
  PropertiesService.getScriptProperties().setProperty(PROP.urlScript, url);
  return url;
}

function htmlVinculacion(entorno, enlace) {
  var seguro = escaparHtml(enlace);
  return '<div style="font:14px/1.5 Arial,sans-serif;color:#2C1810">' +
    (entorno === 'qa'
      ? '<p style="background:#F7EACB;padding:6px 10px;border-radius:6px"><b>Hoja de PRUEBAS.</b> ' +
        'Este enlace abre la app de QA. Nunca lo abras en la tablet de la tienda.</p>'
      : '') +
    '<ol style="padding-left:18px;margin:0 0 10px">' +
    '<li>Copia el enlace.</li>' +
    '<li>Ábrelo en Chrome de la tablet (por ejemplo, mándatelo por WhatsApp).</li>' +
    '<li>En la tablet toca <b>Vincular</b>.</li></ol>' +
    '<textarea id="e" readonly style="width:100%;height:110px;font:12px monospace">' + seguro +
    '</textarea>' +
    '<p><button onclick="var t=document.getElementById(\'e\');t.select();' +
    'try{navigator.clipboard.writeText(t.value);}catch(x){document.execCommand(\'copy\');}' +
    'this.textContent=\'Copiado\'">Copiar enlace</button></p>' +
    '<p style="color:#6B5B4E;font-size:12px">El enlace incluye la clave de la tablet: no lo ' +
    'compartas con nadie más. Si se filtra, usa Casa Belén → Cambiar clave de la tablet.</p></div>';
}

// ===========================================================================
// Aplicación web (lo que llama la tablet)
// ===========================================================================

function doGet() {
  return respuestaJson({
    ok: true, servicio: 'Casa Belén · punto de venta', version: VERSION_PROTOCOLO, script: REVISION_SCRIPT,
  });
}

/**
 * La tablet manda POST con cuerpo text/plain (JSON). Así el navegador no
 * hace la consulta previa de CORS que Apps Script no contesta.
 */
function doPost(e) {
  var peticion;
  try {
    peticion = JSON.parse((e && e.postData && e.postData.contents) || '');
  } catch (err) {
    return respuestaJson(fallo('datos', 'La petición no es JSON válido'));
  }
  try {
    return respuestaJson(atender(peticion));
  } catch (err) {
    console.error(err);
    return respuestaJson(fallo('interno', String((err && err.message) || err)));
  }
}

function atender(p) {
  if (!p || typeof p !== 'object') return fallo('datos', 'Petición vacía');
  if (p.version !== VERSION_PROTOCOLO) {
    return fallo('version', 'La app y la hoja usan versiones distintas: actualiza el script de la hoja');
  }
  var entorno = entornoDeLaHoja();
  if (!entorno) return fallo('sin-preparar', 'La hoja no está preparada: Casa Belén → Preparar hoja');
  var clave = claveDeLaTablet(false);
  if (!clave) return fallo('sin-clave', 'La hoja no tiene clave: Casa Belén → Vincular tablet');
  if (typeof p.clave !== 'string' || !igualesSeguro(p.clave, clave)) {
    return fallo('clave', 'La clave no coincide: vuelve a vincular la tablet');
  }
  if (p.entorno !== entorno) {
    return fallo('entorno', entorno === 'qa'
      ? 'Esta es la hoja de PRUEBAS: solo la app de QA puede usarla'
      : 'Esta es la hoja real de la tienda: la app de QA no puede usarla');
  }

  var base = {
    ok: true,
    version: VERSION_PROTOCOLO,
    entorno: entorno,
    hoja: SpreadsheetApp.getActiveSpreadsheet().getName(),
  };

  if (p.accion === 'estado') return base;
  if (p.accion === 'sincronizar') return conCandado(function () { return sincronizar(p.datos || {}, base); });
  if (p.accion === 'reporte') {
    var cajaId = p.datos && p.datos.cajaId;
    if (!esId(cajaId)) return fallo('datos', 'Falta la caja del reporte');
    return conCandado(function () {
      var r = reenviarReporte(cajaId);
      return r.ok ? Object.assign({}, base, { reporte: { estado: 'enviado', en: r.en } }) : r;
    });
  }
  return fallo('datos', 'Acción desconocida: ' + p.accion);
}

/**
 * Sube lo pendiente de la tablet y regresa el catálogo y las existencias
 * ya con lo subido descontado (en ese orden, en la misma llamada). Si con
 * esto un corte ya está completo, manda su reporte por correo.
 */
function sincronizar(datos, base) {
  var ahora = new Date();
  var catalogo = construirCatalogo();
  asegurarExistencias(catalogo);
  asegurarColumnaReporte();
  // Antes de descontar ventas: si cambiaron una Unidad (g ↔ kg), lo que ya
  // había pasa a la unidad nueva.
  convertirCambiosDeUnidad(ahora);
  var unidades = unidadesPorClave();

  var ventas = registrarVentas(lista(datos.ventas), catalogo, unidades, ahora);
  var gastos = registrarGastos(lista(datos.gastos), ahora);
  var cortes = registrarCortes(lista(datos.cajas), ahora);
  // Además de las cajas que acaba de subir, la tablet pregunta por el
  // reporte de su último corte mientras no sepa si ya salió.
  var consultados = lista(datos.reportes).filter(esId).slice(0, 10);
  var reportes = procesarReportes(cortes.aceptados.concat(consultados));
  PropertiesService.getScriptProperties().setProperty(PROP.ultimaSincronizacion, String(Date.now()));

  return Object.assign({}, base, {
    generadoEn: Date.now(),
    aceptados: { ventas: ventas.aceptados, gastos: gastos.aceptados, cajas: cortes.aceptados },
    rechazados: ventas.rechazados.concat(gastos.rechazados, cortes.rechazados),
    catalogo: {
      categorias: catalogo.categorias,
      productos: catalogo.productos,
      errores: catalogo.errores,
    },
    existencias: calcularExistencias(),
    reportes: reportes,
  });
}

function respuestaJson(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}

function fallo(error, mensaje) {
  return { ok: false, version: VERSION_PROTOCOLO, error: error, mensaje: mensaje };
}

function conCandado(fn) {
  var candado = LockService.getScriptLock();
  candado.waitLock(30000);
  try {
    return fn();
  } finally {
    candado.releaseLock();
  }
}

// ===========================================================================
// Preparar hoja
// ===========================================================================

/** Crea pestañas, encabezados, formatos y el catálogo inicial. Se puede repetir. */
function prepararHoja(entorno) {
  if (entorno !== 'produccion' && entorno !== 'qa') throw new Error('Entorno inválido: ' + entorno);
  var props = PropertiesService.getScriptProperties();
  var actual = props.getProperty(PROP.entorno);
  if (actual && actual !== entorno) throw new Error('Esta hoja ya está preparada como ' + actual);
  props.setProperty(PROP.entorno, entorno);

  var libro = SpreadsheetApp.getActiveSpreadsheet();
  libro.setSpreadsheetTimeZone(ZONA_HORARIA);
  libro.setSpreadsheetLocale(CONFIGURACION_REGIONAL);

  ORDEN_TABLAS.forEach(function (clave, i) {
    var t = TABLAS[clave];
    var hoja = libro.getSheetByName(t.nombre);
    if (!hoja) hoja = libro.insertSheet(t.nombre, i);
    var encabezado = hoja.getRange(1, 1, 1, t.columnas.length);
    if (String(encabezado.getValues()[0][0]) === '') encabezado.setValues([t.columnas]);
    encabezado.setFontWeight('bold').setBackground('#F2EAD8');
    hoja.setFrozenRows(1);
  });

  // Quita la pestaña vacía que trae una hoja nueva.
  ['Hoja 1', 'Sheet1', 'Hoja1'].forEach(function (nombre) {
    var hoja = libro.getSheetByName(nombre);
    if (hoja && hoja.getLastRow() === 0 && libro.getSheets().length > 1) libro.deleteSheet(hoja);
  });

  sembrarCatalogoInicial();
  darFormato(libro);
  asegurarColumnaReporte();

  var catalogo = construirCatalogo();
  asegurarExistencias(catalogo);
  proteger(libro);

  return {
    categorias: catalogo.categorias.length,
    productos: catalogo.productos.length,
    existencias: Math.max(0, hoja('existencias').getLastRow() - 1),
    errores: catalogo.errores,
  };
}

function sembrarCatalogoInicial() {
  if (typeof CATALOGO_INICIAL === 'undefined') return;
  var cats = hoja('categorias');
  if (cats.getLastRow() < 2) {
    escribirFilas(cats, CATALOGO_INICIAL.categorias.map(function (c) { return [celda(c[0]), celda(c[1])]; }));
  }
  var prods = hoja('productos');
  if (prods.getLastRow() < 2) {
    escribirFilas(prods, CATALOGO_INICIAL.productos.map(function (f) {
      return f.map(function (v) { return typeof v === 'string' ? celda(v) : v; });
    }));
  }
}

function darFormato(libro) {
  var formatos = {
    productos: { 'D2:G': FORMATO_DINERO, 'J2:J': '0.###' },
    existencias: { 'E2:F': '#,##0.###', 'H2:I': '#,##0.###' },
    movimientos: { 'B2:B': FORMATO_FECHA, 'G2:G': '#,##0.###' },
    ventas: { 'C2:C': FORMATO_FECHA, 'G2:K': FORMATO_DINERO, 'L2:L': FORMATO_FECHA },
    detalle: { 'C2:C': FORMATO_FECHA, 'I2:J': FORMATO_DINERO },
    pagos: { 'C2:C': FORMATO_FECHA, 'E2:E': FORMATO_DINERO },
    gastos: { 'B2:B': FORMATO_FECHA, 'E2:E': FORMATO_DINERO, 'G2:G': FORMATO_FECHA },
    cortes: { 'B2:C': FORMATO_FECHA, 'D2:D': FORMATO_DINERO, 'F2:K': FORMATO_DINERO,
      'L2:M': FORMATO_DINERO, 'N2:O': FORMATO_FECHA },
  };
  Object.keys(formatos).forEach(function (clave) {
    var h = hoja(clave);
    Object.keys(formatos[clave]).forEach(function (a1) {
      h.getRange(a1).setNumberFormat(formatos[clave][a1]);
    });
  });

  var categorias = hoja('categorias');
  var productos = hoja('productos');
  productos.getRange('B2:B').setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInRange(categorias.getRange('B2:B'), true)
      .setAllowInvalid(false)
      .setHelpText('Elige una categoría de la pestaña Categorías')
      .build(),
  );
  productos.getRange('K2:K').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Sí', 'No'], true).setAllowInvalid(false).build(),
  );
  productos.getRange('A1').setNote(
    'ID: lo llena el script. No lo cambies: las ventas y las existencias lo usan.\n' +
      'Para dejar de vender un producto pon Activo = No (no borres el renglón).',
  );
  productos.getRange('I1').setNote(
    'Artículo: solo para lo que sale de un mismo costal o garrafa (p. ej. «Soya APF»). ' +
      'Vacío = el producto lleva su propia existencia.',
  );
  productos.getRange('J1').setNote(
    'Descuenta: cuánto resta cada venta de la existencia del artículo (p. ej. 1000 g). Vacío = 1.',
  );
  productos.getRange('H1').setNote('Variantes: separadas por coma (p. ej. «Amarillo, Azul, Rojo»).');

  var existencias = hoja('existencias');
  existencias.hideColumns(1);
  existencias.getRange('H1').setNote(
    'Entrada: lo que llegó (piezas o gramos). Luego usa Casa Belén → Registrar entradas y conteos.',
  );
  existencias.getRange('I1').setNote(
    'Conteo: lo que contaste físicamente. El script registra la diferencia como ajuste.',
  );
  existencias.getRange('F1').setNote('Mínimo: si la existencia llega a este número, Estado dice «Reabastecer».');
  existencias.getRange('H2:I').setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireNumberGreaterThanOrEqualTo(0)
      .setAllowInvalid(false)
      .setHelpText('Escribe un número (piezas o gramos)')
      .build(),
  );
}

function proteger(libro) {
  TABLAS_AUTOMATICAS.forEach(function (clave) {
    var h = hoja(clave);
    if (h.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) return;
    h.protect()
      .setDescription('La llena la tablet o el menú Casa Belén. Corregir aquí descuadra la hoja.')
      .setWarningOnly(true);
  });
  var existencias = hoja('existencias');
  if (!existencias.getProtections(SpreadsheetApp.ProtectionType.RANGE).length) {
    existencias.getRange('A:E').protect()
      .setDescription('Existencia calculada: usa las columnas Entrada y Conteo')
      .setWarningOnly(true);
  }
  libro.setActiveSheet(hoja('productos'));
}

// ===========================================================================
// Catálogo (pestañas Categorías y Productos)
// ===========================================================================

/**
 * Lee Categorías y Productos y arma lo que recibe la tablet. Completa los ID
 * vacíos (y los escribe en la hoja). Los renglones con error no se mandan.
 *
 * Regresa también `todos`: el artículo y lo que descuenta cada producto,
 * activo o no, para descontar ventas de productos que ya se desactivaron.
 * «Descuenta» ya va en la unidad de su existencia (½ kg → 0.5 si la Unidad
 * es kg): así la usan la hoja y la tablet. `unidadPorArticulo` dice con qué
 * unidad nacen los renglones nuevos de Existencias.
 */
function construirCatalogo() {
  var errores = [];
  var unidades = unidadesPorClave();
  var unidadPorArticulo = {};

  // ---- Categorías ----
  var tc = leerTabla('categorias');
  var idsCat = completarIds(tc, 0, function (f) { return f[1]; }, function (f) { return slug(f[1]); });
  var categorias = [];
  var categoriaPorNombre = {};
  var nombreCategoria = {};
  var vistosCat = {};
  tc.filas.forEach(function (f, i) {
    var nombre = texto(f[1]);
    if (!nombre) return;
    var id = idsCat[i];
    if (vistosCat[id]) return errores.push(error('Categorías', i + 2, 'ID repetido «' + id + '»'));
    vistosCat[id] = true;
    categorias.push({ id: id, nombre: nombre });
    categoriaPorNombre[normalizar(nombre)] = id;
    nombreCategoria[id] = nombre;
  });

  // ---- Productos ----
  var tp = leerTabla('productos');
  var ids = completarIds(tp, 0, function (f) { return f[2]; }, function (f) {
    var cat = categoriaPorNombre[normalizar(f[1])] || slug(f[1]);
    return slug(cat + '-' + f[2]);
  });
  var productos = [];
  var todos = {};
  var vistos = {};

  tp.filas.forEach(function (f, i) {
    var fila = i + 2;
    var nombre = texto(f[2]);
    if (!nombre && !texto(f[1])) return; // renglón vacío
    var id = ids[i];
    var mal = function (m) { errores.push(error('Productos', fila, (nombre || id) + ': ' + m)); };
    if (!nombre) return mal('falta el nombre');
    if (vistos[id]) return mal('ID repetido «' + id + '»');
    vistos[id] = true;

    var articulo = texto(f[8]);
    var base = articulo || id;
    var variantes = texto(f[7]).split(',').map(texto).filter(function (v, j, arr) {
      return v && arr.indexOf(v) === j;
    });
    var leida = leerDescuenta(f[9]);
    if (leida && (isNaN(leida.cantidad) || leida.cantidad <= 0)) {
      return mal('«Descuenta» debe ser un número mayor a cero (o una cantidad como «1 kg» o «500 g»)');
    }
    var unidad = unidadPorArticulo[base] || unidadDeExistencia(base, variantes, unidades);
    if (!unidad) {
      // Artículo sin renglón en Existencias todavía: el del catálogo inicial
      // o, si «Descuenta» lleva unidad de peso, esa.
      unidad = unidadDe(unidadInicial(articulo));
      if (!GRAMOS_POR[unidad] && leida && leida.unidad) unidad = leida.unidad;
    }
    unidadPorArticulo[base] = unidad;
    var descuenta = descuentaEnUnidad(leida, unidad);
    if (descuenta.error) return mal(descuenta.error);
    todos[id] = { articulo: articulo, descuenta: descuenta.cantidad, nombre: nombre };

    if (normalizar(f[10]) === 'no') return; // inactivo

    var categoriaId = categoriaPorNombre[normalizar(f[1])];
    if (!categoriaId) return mal('la categoría «' + texto(f[1]) + '» no existe en Categorías');

    var precio = leerPrecio(f);
    if (precio.error) return mal(precio.error);

    var producto = { id: id, categoriaId: categoriaId, nombre: nombre, precio: precio.precio };
    if (variantes.length) producto.variantes = variantes;
    if (articulo) producto.articulo = articulo;
    if (descuenta.cantidad !== 1) producto.descuenta = descuenta.cantidad;
    productos.push(producto);
  });

  return {
    categorias: categorias,
    productos: productos,
    errores: errores,
    todos: todos,
    nombreCategoria: nombreCategoria,
    unidadPorArticulo: unidadPorArticulo,
  };
}

/**
 * «Descuenta» tal como está en la hoja: un número (1000, 3) o una cantidad
 * con unidad de peso («1 kg», «0.5 kg», «½ kg», «1,5 kg», «500 g»). null si
 * está vacía; cantidad NaN si no se entiende.
 */
function leerDescuenta(valor) {
  if (valor === null || valor === undefined || texto(valor) === '') return null;
  if (typeof valor === 'number') return { cantidad: valor, unidad: null };
  var t = normalizar(valor).replace(/(\d*)\s*([½¼¾])/g, function (_, entero, fraccion) {
    return String((entero ? Number(entero) : 0) + FRACCIONES[fraccion]);
  });
  var m = /^([\d.,]+)\s*([a-z.\s]*)$/.exec(t);
  if (!m) return { cantidad: NaN, unidad: null };
  var cantidad = numeroConComa(m[1]);
  var u = m[2].replace(/[\s.]/g, '');
  if (!u || /^(pieza|piezas|pza|pzas|pz)$/.test(u)) return { cantidad: cantidad, unidad: null };
  var unidad = unidadDePeso(u);
  return unidad ? { cantidad: cantidad, unidad: unidad } : { cantidad: NaN, unidad: null };
}

/** «1,000» → 1000 (miles); «1,5» → 1.5 (coma decimal); «0.5» → 0.5. */
function numeroConComa(t) {
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''));
  if (t.indexOf(',') >= 0 && t.indexOf('.') < 0) return Number(t.replace(',', '.'));
  return t === '' ? NaN : Number(t);
}

/**
 * Lo que descuenta una pieza vendida, en la unidad de su existencia. En
 * artículos por peso, «Descuenta» sin unidad va en gramos (así venía el
 * catálogo: 1000 y 500) y se convierte; con unidad («½ kg») también.
 * Vacía: 1 de su unidad.
 */
function descuentaEnUnidad(leida, unidad) {
  if (!leida) return { cantidad: 1 };
  var cantidad;
  if (leida.unidad) {
    if (!GRAMOS_POR[unidad]) {
      return { error: '«Descuenta» está en ' + leida.unidad + ', pero su existencia se cuenta por ' + unidad +
        ': en Existencias cambia su Unidad a kg o g' };
    }
    cantidad = leida.cantidad * GRAMOS_POR[leida.unidad] / GRAMOS_POR[unidad];
  } else if (GRAMOS_POR[unidad]) {
    if (leida.cantidad < DESCUENTA_MINIMA_EN_GRAMOS) {
      return { error: '«Descuenta» de un artículo por peso va en gramos (1 kg = 1000) o con su unidad, ' +
        'p. ej. «' + numeroConMiles(leida.cantidad) + ' kg»' };
    }
    cantidad = leida.cantidad / GRAMOS_POR[unidad];
  } else {
    cantidad = leida.cantidad;
  }
  cantidad = redondear(cantidad);
  if (cantidad <= 0) return { error: '«Descuenta» es demasiado chica para la unidad de su existencia' };
  return { cantidad: cantidad };
}

/** Precio en pesos de la hoja → precio en centavos de la app. */
function leerPrecio(f) {
  var general = numero(f[3]);
  var alumno = numero(f[4]);
  var minimo = numero(f[5]);
  var maximo = numero(f[6]);
  var invalido = [general, alumno, minimo, maximo].some(function (n) { return n !== null && (isNaN(n) || n < 0); });
  if (invalido) return { error: 'algún precio no es un número válido' };

  if (minimo !== null || maximo !== null) {
    if (minimo === null || maximo === null) return { error: 'un producto variable necesita precio mínimo y máximo' };
    if (minimo <= 0 || maximo < minimo) return { error: 'el precio mínimo debe ser mayor a 0 y menor o igual al máximo' };
    return { precio: { tipo: 'variable', minimo: centavos(minimo), maximo: centavos(maximo) } };
  }
  if (general === null || general <= 0) return { error: 'falta el Precio General' };
  if (alumno === null || centavos(alumno) === centavos(general)) {
    return { precio: { tipo: 'fijo', centavos: centavos(general) } };
  }
  if (alumno <= 0) return { error: 'el Precio Alumno debe ser mayor a cero (o déjalo vacío)' };
  return { precio: { tipo: 'tarifas', general: centavos(general), alumno: centavos(alumno) } };
}

/**
 * Llena los ID vacíos de una tabla con `base(fila)` (sin repetir) y los
 * escribe en la hoja. Regresa la lista de ID por renglón.
 */
function completarIds(tabla, columna, tieneDatos, base) {
  var usados = {};
  tabla.filas.forEach(function (f) {
    var id = texto(f[columna]);
    if (id) usados[id] = true;
  });
  var cambio = false;
  var ids = tabla.filas.map(function (f) {
    var id = texto(f[columna]);
    if (id || !texto(tieneDatos(f))) return id;
    var raiz = base(f) || 'producto';
    id = raiz;
    for (var n = 2; usados[id]; n++) id = raiz + '-' + n;
    usados[id] = true;
    cambio = true;
    return id;
  });
  if (cambio) {
    tabla.hoja.getRange(2, columna + 1, ids.length, 1).setValues(ids.map(function (id) { return [id]; }));
  }
  return ids;
}

// ===========================================================================
// Existencias y movimientos
// ===========================================================================

/** Clave de existencia: el artículo (o el ID del producto) y la variante. */
function claveExistencia(base, variante) {
  return variante ? base + ' | ' + variante : base;
}

/** Agrega a Existencias los artículos y variantes que aún no tienen renglón. */
function asegurarExistencias(catalogo) {
  var h = hoja('existencias');
  var t = leerTabla('existencias');
  var existentes = {};
  t.filas.forEach(function (f) { existentes[texto(f[0])] = true; });

  var nuevas = [];
  catalogo.productos.forEach(function (p) {
    var base = p.articulo || p.id;
    var nombre = p.articulo || p.nombre;
    var unidad = (catalogo.unidadPorArticulo && catalogo.unidadPorArticulo[base]) || unidadDe(unidadInicial(p.articulo));
    (p.variantes || ['']).forEach(function (v) {
      var clave = claveExistencia(base, v);
      if (existentes[clave]) return;
      existentes[clave] = true;
      nuevas.push([clave, nombre, v, unidad]);
    });
  });

  if (nuevas.length) {
    var primera = h.getLastRow() + 1;
    escribirFilas(h, nuevas.map(function (n, i) {
      var f = formulasDeExistencia(primera + i);
      return [celda(n[0]), celda(n[1]), celda(n[2]), n[3], f.existencia, '', f.estado, '', '', ''];
    }));
  }
  repararFormulasExistencias();
  return nuevas.length;
}

/**
 * Fórmulas de Existencia (columna E) y Estado (columna G) del renglón r.
 *
 * Van con «;» entre argumentos: así las acepta la hoja en cualquier
 * configuración regional. En México la cambia sola a «,»; en España (y otros
 * países con coma decimal) una «,» es error de análisis (#ERROR!).
 */
function formulasDeExistencia(r) {
  return {
    existencia: '=SUMIF(Movimientos!D:D;A' + r + ';Movimientos!G:G)',
    estado: '=IF(F' + r + '="";"";IF(E' + r + '<=F' + r + ';"Reabastecer";""))',
  };
}

/**
 * Vuelve a poner las fórmulas de Existencia y Estado si a algún renglón le
 * faltan, tienen error (#ERROR!, #REF!…) o apuntan a otro renglón; p. ej. si
 * alguien escribió un número encima o la hoja cambió de configuración
 * regional. No toca Mínimo, Entrada, Conteo ni Nota. Regresa cuántos
 * renglones estaban mal.
 */
function repararFormulasExistencias() {
  var h = hoja('existencias');
  var n = h.getLastRow() - 1;
  if (n < 1) return 0;
  var rango = h.getRange(2, 5, n, 3); // E:G
  var formulas = rango.getFormulas();
  var valores = rango.getValues();
  var esperadas = [];
  var malas = 0;
  for (var i = 0; i < n; i++) {
    var f = formulasDeExistencia(i + 2);
    esperadas.push(f);
    var bien = mismaFormula(formulas[i][0], f.existencia) && typeof valores[i][0] === 'number' &&
      mismaFormula(formulas[i][2], f.estado) && !esError(valores[i][2]);
    if (!bien) malas++;
  }
  if (!malas) return 0;
  h.getRange(2, 5, n, 1).setValues(esperadas.map(function (f) { return [f.existencia]; }));
  h.getRange(2, 7, n, 1).setValues(esperadas.map(function (f) { return [f.estado]; }));
  return malas;
}

/** Compara fórmulas sin importar «,» o «;», espacios ni mayúsculas. */
function mismaFormula(a, b) {
  var normal = function (f) { return String(f).replace(/\s+/g, '').replace(/;/g, ',').toUpperCase(); };
  return normal(a) === normal(b);
}

function esError(valor) {
  return typeof valor === 'string' && valor.charAt(0) === '#';
}

function unidadInicial(articulo) {
  if (articulo && typeof CATALOGO_INICIAL !== 'undefined' && CATALOGO_INICIAL.unidades[articulo]) {
    return CATALOGO_INICIAL.unidades[articulo];
  }
  return UNIDAD_POR_DEFECTO;
}

function unidadesPorClave() {
  var unidades = {};
  leerTabla('existencias').filas.forEach(function (f) {
    unidades[texto(f[0])] = unidadDe(f[3]);
  });
  return unidades;
}

/** Unidad del renglón de Existencias de un producto (o de su primera variante que tenga renglón). */
function unidadDeExistencia(base, variantes, unidades) {
  var claves = variantes.length ? variantes.map(function (v) { return claveExistencia(base, v); }) : [base];
  for (var i = 0; i < claves.length; i++) {
    if (Object.prototype.hasOwnProperty.call(unidades, claves[i])) return unidades[claves[i]];
  }
  return null;
}

/** «kg», «Kg», «kilos»… → 'kg'; «g», «gr», «gramos»… → 'g'; otra cosa → null. */
function unidadDePeso(valor) {
  var u = normalizar(valor).replace(/[\s.]/g, '');
  if (/^(kg|kgs|kilo|kilos|kilogramo|kilogramos)$/.test(u)) return 'kg';
  if (/^(g|gr|grs|gramo|gramos)$/.test(u)) return 'g';
  return null;
}

/** Unidad de un renglón de Existencias: kg o g (como sea que la escribieron), lo que diga, o pieza. */
function unidadDe(valor) {
  return unidadDePeso(valor) || texto(valor) || UNIDAD_POR_DEFECTO;
}

/**
 * Si alguien cambió la Unidad de un renglón de Existencias de g a kg (o al
 * revés), convierte lo que ya había con un ajuste: 25,000 g → 25 kg. Se nota
 * porque el último movimiento de esa clave quedó en la otra unidad (cada
 * movimiento guarda la unidad con que se escribió). Corre antes de escribir
 * cualquier movimiento nuevo; regresa cuántas claves convirtió.
 */
function convertirCambiosDeUnidad(ahora) {
  var sumas = {};
  var ultima = {};
  leerTabla('movimientos').filas.forEach(function (f) {
    var clave = texto(f[3]);
    var cantidad = Number(f[6]);
    if (!clave || texto(f[6]) === '' || isNaN(cantidad)) return;
    sumas[clave] = (sumas[clave] || 0) + cantidad;
    ultima[clave] = unidadDePeso(f[7]);
  });

  var filas = [];
  var t = leerTabla('existencias');
  t.filas.forEach(function (f, i) {
    var clave = texto(f[0]);
    var antes = ultima[clave];
    var ahoraEn = unidadDePeso(f[3]);
    if (!clave || !antes || !ahoraEn || antes === ahoraEn) return;
    var factor = GRAMOS_POR[antes] / GRAMOS_POR[ahoraEn];
    var total = redondear(sumas[clave] || 0);
    var convertido = redondear(total * factor);
    filas.push([Utilities.getUuid(), ahora, 'Ajuste', celda(clave), celda(f[1]), celda(f[2]),
      redondear(convertido - total), ahoraEn, 'Hoja',
      'Cambio de unidad: ' + numeroConMiles(total) + ' ' + antes + ' = ' + numeroConMiles(convertido) + ' ' + ahoraEn]);
    // El Mínimo también estaba en la unidad de antes.
    var minimo = numero(f[5]);
    if (minimo !== null && !isNaN(minimo)) t.hoja.getRange(i + 2, 6).setValues([[redondear(minimo * factor)]]);
  });
  escribirFilas(hoja('movimientos'), filas);
  return filas.length;
}

/** Suma de Movimientos por clave. Es la misma cuenta que la fórmula de Existencias. */
function sumasDeMovimientos() {
  var sumas = {};
  leerTabla('movimientos').filas.forEach(function (f) {
    var clave = texto(f[3]);
    var cantidad = Number(f[6]);
    if (!clave || isNaN(cantidad)) return;
    sumas[clave] = (sumas[clave] || 0) + cantidad;
  });
  return sumas;
}

/**
 * Existencia de cada renglón de Existencias: { clave: { cantidad, unidad } }.
 * Solo los que tienen algún movimiento: sin conteo, entrada ni venta, la
 * hoja no sabe cuánto hay y la tablet no muestra nada (en vez de «0»).
 */
function calcularExistencias() {
  var sumas = sumasDeMovimientos();
  var resultado = {};
  leerTabla('existencias').filas.forEach(function (f) {
    var clave = texto(f[0]);
    if (!clave || !Object.prototype.hasOwnProperty.call(sumas, clave)) return;
    resultado[clave] = { cantidad: redondear(sumas[clave]), unidad: unidadDe(f[3]) };
  });
  return resultado;
}

/**
 * Aviso antes de registrar conteos: cuándo sincronizó la tablet por última
 * vez. Un conteo compara contra lo que dice la hoja; una venta que la tablet
 * aún no sube se descontaría dos veces (en el ajuste y al subir). Regresa ''
 * si no hay ningún conteo capturado (las entradas solo suman: no necesitan
 * aviso).
 */
function avisoDeConteo(ahora) {
  var hayConteo = leerTabla('existencias').filas.some(function (f) { return texto(f[8]) !== ''; });
  if (!hayConteo) return '';
  var ultima = Number(PropertiesService.getScriptProperties().getProperty(PROP.ultimaSincronizacion));
  var cuando = ultima
    ? 'La tablet se sincronizó por última vez ' + describirMomento(new Date(ultima), ahora) + '.\n\n' +
      'Si vendió algo después y no lo ha subido, contesta «No» y espera a que la tablet diga «Hoja al día».'
    : 'La tablet todavía no se ha sincronizado con esta hoja.\n\n' +
      'Si ya vendió algo, contesta «No», vincúlala y espera a que diga «Hoja al día».';
  return cuando + ' Si no, esa venta se descontaría dos veces.\n\n¿Registrar los conteos?';
}

/** «hoy a las 7:42 p. m. (hace 3 min)», «ayer a las 9:05 a. m.» o «el 18/11/2026 a la 1:30 p. m.». */
function describirMomento(fecha, ahora) {
  var dia = function (d) { return Utilities.formatDate(d, ZONA_HORARIA, 'yyyy-MM-dd'); };
  var hora = horaCorta(fecha);
  var reloj = (/^1:/.test(hora) ? 'a la ' : 'a las ') + hora;
  if (dia(fecha) === dia(ahora)) {
    var minutos = Math.max(0, Math.floor((ahora.getTime() - fecha.getTime()) / 60000));
    var hace = minutos < 1 ? 'hace menos de un minuto'
      : minutos < 60 ? 'hace ' + minutos + ' min'
      : 'hace ' + Math.floor(minutos / 60) + ' h';
    return 'hoy ' + reloj + ' (' + hace + ')';
  }
  if (dia(fecha) === dia(new Date(ahora.getTime() - 24 * 3600 * 1000))) return 'ayer ' + reloj;
  var d = dia(fecha).split('-');
  return 'el ' + d[2] + '/' + d[1] + '/' + d[0] + ' ' + reloj;
}

/** «7:42 p. m.», «1:05 a. m.» (hora de la Ciudad de México). */
function horaCorta(fecha) {
  var hm = Utilities.formatDate(fecha, ZONA_HORARIA, 'HH:mm').split(':');
  var h = Number(hm[0]);
  return ((h + 11) % 12 + 1) + ':' + hm[1] + (h < 12 ? ' a. m.' : ' p. m.');
}

/**
 * Convierte las columnas Entrada y Conteo de Existencias en movimientos y
 * las limpia. Conteo registra un ajuste por la diferencia con la existencia
 * (de 0 si no hubo diferencia: así queda constancia de cuándo se contó, y un
 * artículo contado en 0 pasa a «Sin existencias» en la tablet).
 */
function registrarEntradasYConteos() {
  return conCandado(function () {
    var ahora = new Date();
    // Si cambiaron una Unidad (g ↔ kg), primero se convierte lo que había:
    // el conteo y la entrada ya vienen en la unidad nueva.
    var convertidas = convertirCambiosDeUnidad(ahora);
    var t = leerTabla('existencias');
    var sumas = sumasDeMovimientos();
    var movimientos = [];
    var errores = [];
    var r = { entradas: 0, ajustes: 0, sinDiferencia: 0, convertidas: convertidas, errores: errores };
    var captura = t.filas.map(function (f) { return [f[7], f[8], f[9]]; });
    var cambio = false;

    t.filas.forEach(function (f, i) {
      var fila = i + 2;
      var entrada = numero(f[7]);
      var conteo = numero(f[8]);
      if (entrada === null && conteo === null) return;
      var clave = texto(f[0]);
      var nombre = texto(f[1]) + (texto(f[2]) ? ' · ' + texto(f[2]) : '');
      if (!clave) return errores.push({ fila: fila, mensaje: 'renglón sin clave' });
      if (entrada !== null && (isNaN(entrada) || entrada <= 0)) {
        return errores.push({ fila: fila, mensaje: nombre + ': la entrada debe ser mayor a cero' });
      }
      if (conteo !== null && (isNaN(conteo) || conteo < 0)) {
        return errores.push({ fila: fila, mensaje: nombre + ': el conteo no puede ser negativo' });
      }

      var nota = texto(f[9]);
      var actual = sumas[clave] || 0;
      var mov = function (tipo, cantidad, notaMov) {
        return [Utilities.getUuid(), ahora, tipo, celda(clave), celda(f[1]), celda(f[2]), redondear(cantidad),
          unidadDe(f[3]), 'Hoja', celda(notaMov)];
      };
      if (entrada !== null) {
        movimientos.push(mov('Entrada', entrada, nota));
        actual += entrada;
        r.entradas++;
      }
      if (conteo !== null) {
        var diferencia = redondear(conteo - actual);
        movimientos.push(mov('Ajuste', diferencia, 'Conteo: ' + conteo + (nota ? ' · ' + nota : '')));
        if (diferencia !== 0) r.ajustes++;
        else r.sinDiferencia++;
      }
      sumas[clave] = conteo !== null ? conteo : actual;
      captura[i] = ['', '', ''];
      cambio = true;
    });

    escribirFilas(hoja('movimientos'), movimientos);
    if (cambio) t.hoja.getRange(2, 8, captura.length, 3).setValues(captura);
    repararFormulasExistencias();
    return r;
  });
}

// ===========================================================================
// Lo que sube la tablet
// ===========================================================================

function registrarVentas(ventas, catalogo, unidades, ahora) {
  var hv = hoja('ventas');
  var yaEstan = idsDe('ventas', 0);
  var r = { aceptados: [], rechazados: [] };
  var filasVentas = [];
  var filasDetalle = [];
  var filasPagos = [];
  var filasMov = [];

  ventas.forEach(function (v) {
    var motivo = problemaDeVenta(v);
    if (motivo) return r.rechazados.push({ tipo: 'venta', id: idSeguro(v), motivo: motivo });
    r.aceptados.push(v.id);
    if (yaEstan[v.id]) return;
    yaEstan[v.id] = true;

    var fecha = new Date(v.creadaEn);
    var cliente = TIPOS_CLIENTE[v.tipoCliente];
    var porForma = { efectivo: 0, tarjeta: 0, transferencia: 0 };
    v.pagos.forEach(function (p) { porForma[p.forma] += p.monto; });
    var piezas = v.lineas.reduce(function (s, l) { return s + l.cantidad; }, 0);

    filasVentas.push([celda(v.id), v.folio, fecha, celda(v.cajaId), cliente, piezas, pesos(v.total),
      pesos(porForma.efectivo), pesos(porForma.tarjeta), pesos(porForma.transferencia),
      pesos(v.cambio), ahora]);

    v.lineas.forEach(function (l, i) {
      filasDetalle.push([celda(v.id), v.folio, fecha, celda(l.productoId), celda(l.nombre),
        celda(catalogo.nombreCategoria[l.categoriaId] || l.categoriaId), celda(l.variante),
        l.cantidad, pesos(l.precioUnitario), pesos(l.precioUnitario * l.cantidad), cliente,
        l.precioCapturado ? 'Sí' : 'No', l.fueraDeRango ? 'Sí' : '']);

      var info = catalogo.todos[l.productoId] || { articulo: '', descuenta: 1, nombre: l.nombre };
      var base = info.articulo || l.productoId;
      var clave = claveExistencia(base, l.variante);
      filasMov.push([celda(v.id + ':' + (i + 1)), fecha, 'Venta', celda(clave), celda(info.articulo || l.nombre),
        celda(l.variante), -redondear(l.cantidad * info.descuenta), unidades[clave] || UNIDAD_POR_DEFECTO,
        'Venta #' + v.folio, '']);
    });

    v.pagos.forEach(function (p) {
      filasPagos.push([celda(v.id), v.folio, fecha, FORMAS_PAGO[p.forma], pesos(p.monto), celda(p.referencia)]);
    });
  });

  escribirFilas(hv, filasVentas);
  escribirFilas(hoja('detalle'), filasDetalle);
  escribirFilas(hoja('pagos'), filasPagos);
  escribirFilas(hoja('movimientos'), filasMov);
  return r;
}

function problemaDeVenta(v) {
  if (!v || typeof v !== 'object' || !esId(v.id)) return 'venta sin ID';
  if (!esEntero(v.folio) || v.folio < 1) return 'folio inválido';
  if (!esFecha(v.creadaEn)) return 'fecha inválida';
  if (!esId(v.cajaId)) return 'venta sin caja';
  if (!TIPOS_CLIENTE[v.tipoCliente]) return 'tipo de cliente inválido';
  if (!Array.isArray(v.lineas) || !v.lineas.length) return 'venta sin productos';
  if (!Array.isArray(v.pagos) || !v.pagos.length) return 'venta sin pagos';
  var lineasMal = v.lineas.some(function (l) {
    return !l || !esId(l.productoId) || typeof l.nombre !== 'string' || !esEntero(l.cantidad) ||
      l.cantidad < 1 || !esEntero(l.precioUnitario) || l.precioUnitario < 0;
  });
  if (lineasMal) return 'algún producto de la venta es inválido';
  var pagosMal = v.pagos.some(function (p) { return !p || !FORMAS_PAGO[p.forma] || !esEntero(p.monto) || p.monto <= 0; });
  if (pagosMal) return 'algún pago de la venta es inválido';
  if (!esEntero(v.total) || !esEntero(v.cambio) || v.cambio < 0) return 'total o cambio inválido';
  var suma = v.lineas.reduce(function (s, l) { return s + l.precioUnitario * l.cantidad; }, 0);
  var abonado = v.pagos.reduce(function (s, p) { return s + p.monto; }, 0);
  if (suma !== v.total || abonado !== v.total) return 'el total no cuadra con productos y pagos';
  return '';
}

function registrarGastos(gastos, ahora) {
  var yaEstan = idsDe('gastos', 0);
  var r = { aceptados: [], rechazados: [] };
  var filas = [];
  gastos.forEach(function (g) {
    var motivo = !g || !esId(g.id) ? 'gasto sin ID'
      : !esFecha(g.creadoEn) ? 'fecha inválida'
        : !esId(g.cajaId) ? 'gasto sin caja'
          : !texto(g.concepto) ? 'gasto sin concepto'
            : !esEntero(g.monto) || g.monto <= 0 ? 'monto inválido' : '';
    if (motivo) return r.rechazados.push({ tipo: 'gasto', id: idSeguro(g), motivo: motivo });
    r.aceptados.push(g.id);
    if (yaEstan[g.id]) return;
    yaEstan[g.id] = true;
    filas.push([celda(g.id), new Date(g.creadoEn), celda(g.cajaId), celda(g.concepto), pesos(g.monto),
      celda(g.nota), ahora]);
  });
  escribirFilas(hoja('gastos'), filas);
  return r;
}

function registrarCortes(cajas, ahora) {
  var yaEstan = idsDe('cortes', 0);
  var r = { aceptados: [], rechazados: [] };
  var filas = [];
  cajas.forEach(function (c) {
    var k = c && c.corte;
    var campos = ['numeroVentas', 'ventasEfectivo', 'ventasTarjeta', 'ventasTransferencia', 'totalVentas',
      'gastos', 'efectivoEsperado', 'efectivoContado', 'diferencia'];
    var motivo = !c || !esId(c.id) ? 'caja sin ID'
      : !esFecha(c.abiertaEn) || !esFecha(c.cerradaEn) ? 'la caja no está cerrada'
        : !esEntero(c.fondoInicial) ? 'fondo inválido'
          : !k || campos.some(function (n) { return !esEntero(k[n]); }) ? 'corte incompleto' : '';
    if (motivo) return r.rechazados.push({ tipo: 'caja', id: idSeguro(c), motivo: motivo });
    r.aceptados.push(c.id);
    if (yaEstan[c.id]) return;
    yaEstan[c.id] = true;
    filas.push([celda(c.id), new Date(c.abiertaEn), new Date(c.cerradaEn), pesos(c.fondoInicial), k.numeroVentas,
      pesos(k.ventasEfectivo), pesos(k.ventasTarjeta), pesos(k.ventasTransferencia), pesos(k.totalVentas),
      pesos(k.gastos), pesos(k.efectivoEsperado), pesos(k.efectivoContado), pesos(k.diferencia), ahora,
      REPORTE_PENDIENTE]);
  });
  escribirFilas(hoja('cortes'), filas);
  return r;
}

// ===========================================================================
// Reporte del corte por correo
// ===========================================================================

var LIMITE_PRODUCTOS_REPORTE = 10;
var MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
var DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Hojas preparadas antes del reporte por correo no tienen la columna «Reporte enviado». */
function asegurarColumnaReporte() {
  var h = hoja('cortes');
  var columna = COLUMNA_REPORTE + 1;
  var encabezado = h.getRange(1, columna);
  if (texto(encabezado.getValues()[0][0])) return;
  encabezado.setValues([[TABLAS.cortes.columnas[COLUMNA_REPORTE]]]).setFontWeight('bold').setBackground('#F2EAD8');
  h.getRange(2, columna, h.getMaxRows() - 1, 1).setNumberFormat(FORMATO_FECHA);
}

/**
 * Manda el reporte de los cortes «Pendiente» que ya tienen todas sus ventas
 * en la hoja (si faltan, espera a una siguiente sincronización). Si el correo
 * falla lo anota y no reintenta solo: la tablet ofrece «Enviar reporte».
 * Regresa el estado del reporte de cada caja de `ids` que ya está en Cortes.
 */
function procesarReportes(ids) {
  var t = leerTabla('cortes');
  var ventasPorCaja = null;
  t.filas.forEach(function (f, i) {
    if (texto(f[COLUMNA_REPORTE]) !== REPORTE_PENDIENTE) return;
    ventasPorCaja = ventasPorCaja || contarVentasPorCaja();
    if ((ventasPorCaja[texto(f[0])] || 0) < Number(f[4])) return;
    var valor;
    try {
      valor = enviarReporte(f).en;
    } catch (e) {
      console.error(e);
      valor = REPORTE_FALLO + motivoDeCorreo(e);
    }
    anotarReporte(t, i, valor);
  });

  var porId = indicePorId(t);
  var estados = {};
  ids.forEach(function (id) {
    if (Object.prototype.hasOwnProperty.call(porId, id)) {
      estados[id] = estadoDeReporte(t.filas[porId[id]][COLUMNA_REPORTE]);
    }
  });
  return estados;
}

/**
 * Manda el reporte de una caja aunque ya se haya enviado (o el del último
 * corte si `cajaId` está vacío) y anota la hora. Regresa
 * { ok, en, para, periodo } o un fallo.
 */
function reenviarReporte(cajaId) {
  asegurarColumnaReporte();
  var t = leerTabla('cortes');
  var i = cajaId ? indicePorId(t)[cajaId] : t.filas.length - 1;
  if (i === undefined || i < 0) {
    return fallo('sin-corte', cajaId
      ? 'El corte todavía no llega a la hoja: espera a que la tablet diga «Hoja al día» y vuelve a intentar'
      : 'Todavía no hay cortes en la pestaña Cortes');
  }
  var r;
  try {
    r = enviarReporte(t.filas[i]);
  } catch (e) {
    console.error(e);
    return fallo('correo', 'No se pudo enviar el correo: ' + motivoDeCorreo(e));
  }
  anotarReporte(t, i, r.en);
  return { ok: true, en: r.en.getTime(), para: r.para, periodo: r.periodo };
}

function enviarReporte(filaCorte) {
  var reporte = armarReporte(filaCorte);
  var para = correoDelDueno();
  MailApp.sendEmail({
    to: para,
    subject: reporte.asunto,
    body: reporte.texto,
    htmlBody: reporte.html,
    name: 'Casa Belén · Punto de venta',
  });
  return { en: new Date(), para: para, periodo: reporte.periodo };
}

/** La cuenta dueña de la hoja (si Google no la da, la que publicó la aplicación web: es la misma). */
function correoDelDueno() {
  var correo = '';
  try {
    var duena = SpreadsheetApp.getActiveSpreadsheet().getOwner();
    correo = duena ? duena.getEmail() : '';
  } catch (e) {
    // En una unidad compartida la hoja no tiene dueño.
  }
  if (!correo) correo = Session.getEffectiveUser().getEmail();
  if (!correo) throw new Error('Google no dio el correo de la cuenta dueña de la hoja');
  return correo;
}

function anotarReporte(t, i, valor) {
  t.hoja.getRange(i + 2, COLUMNA_REPORTE + 1).setValues([[valor]]);
  t.filas[i][COLUMNA_REPORTE] = valor;
}

function indicePorId(t) {
  var porId = {};
  t.filas.forEach(function (f, i) {
    var id = texto(f[0]);
    if (id) porId[id] = i;
  });
  return porId;
}

function estadoDeReporte(valor) {
  if (esFechaDeHoja(valor)) return { estado: 'enviado', en: valor.getTime() };
  var t = texto(valor);
  if (t === REPORTE_PENDIENTE) return { estado: 'pendiente' };
  if (t.indexOf(REPORTE_FALLO) === 0) return { estado: 'error', mensaje: t.slice(REPORTE_FALLO.length) };
  return { estado: 'sin-enviar' };
}

function contarVentasPorCaja() {
  var n = {};
  leerTabla('ventas').filas.forEach(function (v) {
    var caja = texto(v[3]);
    if (caja) n[caja] = (n[caja] || 0) + 1;
  });
  return n;
}

// ---- Contenido ----

/** Lo que dice el reporte de un renglón de Cortes. Todo el dinero en centavos. */
function datosDelReporte(fila) {
  var cajaId = texto(fila[0]);
  var corte = {
    fondo: centavosDe(fila[3]), ventas: Number(fila[4]) || 0, efectivo: centavosDe(fila[5]),
    tarjeta: centavosDe(fila[6]), transferencia: centavosDe(fila[7]), total: centavosDe(fila[8]),
    gastos: centavosDe(fila[9]), esperado: centavosDe(fila[10]), contado: centavosDe(fila[11]),
    diferencia: centavosDe(fila[12]),
  };

  var ventas = {};
  var ventasEnHoja = 0;
  leerTabla('ventas').filas.forEach(function (v) {
    if (texto(v[3]) !== cajaId) return;
    ventas[texto(v[0])] = true;
    ventasEnHoja++;
  });

  var porProducto = {};
  var fueraDeRango = [];
  leerTabla('detalle').filas.forEach(function (d) {
    if (!ventas[texto(d[0])]) return;
    var clave = texto(d[3]) + '|' + texto(d[6]);
    var p = porProducto[clave] ||
      (porProducto[clave] = { nombre: conVariante(d[4], d[6]), cantidad: 0, importe: 0 });
    p.cantidad += Number(d[7]) || 0;
    p.importe += centavosDe(d[9]);
    if (texto(d[12]) === 'Sí') {
      fueraDeRango.push({ nombre: conVariante(d[4], d[6]), precio: centavosDe(d[8]), folio: d[1] });
    }
  });
  var productos = Object.keys(porProducto).map(function (k) { return porProducto[k]; });
  productos.sort(function (a, b) {
    return b.cantidad - a.cantidad || b.importe - a.importe || (a.nombre < b.nombre ? -1 : 1);
  });

  var gastos = [];
  leerTabla('gastos').filas.forEach(function (g) {
    if (texto(g[2]) !== cajaId) return;
    gastos.push({ concepto: texto(g[3]), monto: centavosDe(g[4]), nota: texto(g[5]) });
  });

  var sumas = sumasDeMovimientos();
  var reabastecer = [];
  leerTabla('existencias').filas.forEach(function (f) {
    var minimo = numero(f[5]);
    if (!texto(f[0]) || minimo === null || isNaN(minimo)) return;
    var existencia = redondear(sumas[texto(f[0])] || 0);
    if (existencia > minimo) return;
    reabastecer.push({
      nombre: conVariante(f[1], f[2]), unidad: unidadDe(f[3]),
      existencia: existencia, minimo: minimo,
    });
  });

  var alertas = [];
  if (corte.diferencia !== 0) {
    alertas.push((corte.diferencia < 0 ? 'Faltante' : 'Sobrante') + ' en caja: ' +
      dinero(Math.abs(corte.diferencia)) + ' (se esperaban ' + dinero(corte.esperado) + ' y se contaron ' +
      dinero(corte.contado) + ').');
  }
  if (fueraDeRango.length) {
    alertas.push(cuantos(fueraDeRango.length, 'precio fuera de rango', 'precios fuera de rango') + ': ' +
      fueraDeRango.map(function (x) { return x.nombre + ' a ' + dinero(x.precio) + ' (venta #' + x.folio + ')'; })
        .join(', ') + '.');
  }
  if (reabastecer.length) {
    var primeros = reabastecer.slice(0, 5).map(function (r) { return r.nombre; }).join(', ');
    alertas.push(cuantos(reabastecer.length, 'producto por reabastecer', 'productos por reabastecer') + ': ' +
      primeros + (reabastecer.length > 5 ? ' y ' + (reabastecer.length - 5) + ' más' : '') + '.');
  }
  if (ventasEnHoja < corte.ventas) {
    var faltan = corte.ventas - ventasEnHoja;
    alertas.push('Faltan ' + cuantos(faltan, 'venta', 'ventas') +
      ' de este corte por llegar a la hoja: el reporte puede estar incompleto.');
  }

  return {
    apertura: new Date(fila[1]),
    cierre: new Date(fila[2]),
    corte: corte,
    productos: productos,
    gastos: gastos,
    reabastecer: reabastecer,
    alertas: alertas,
    url: SpreadsheetApp.getActiveSpreadsheet().getUrl(),
  };
}

function armarReporte(fila) {
  var d = datosDelReporte(fila);
  var qa = entornoDeLaHoja() === 'qa';
  var periodo = periodoCorto(d.apertura, d.cierre);
  var asunto = (qa ? '[PRUEBAS] ' : '') + 'Corte ' + periodo + ' · ' + dinero(d.corte.total) +
    ' · Diferencia ' + diferenciaCorta(d.corte.diferencia);
  return { asunto: asunto, periodo: periodo, texto: textoDelReporte(d, qa), html: htmlDelReporte(d, qa) };
}

/** Renglones del corte, en el mismo orden que la pantalla de la tablet. */
function renglonesDelCorte(c) {
  return [
    ['Fondo inicial', dinero(c.fondo)],
    ['+ Ventas en efectivo', dinero(c.efectivo)],
    ['− Gastos', dinero(c.gastos)],
    ['Efectivo esperado', dinero(c.esperado), true],
    ['Efectivo contado', dinero(c.contado)],
    ['Diferencia', textoDiferencia(c.diferencia), true],
  ];
}

function textoDelReporte(d, qa) {
  var c = d.corte;
  var l = [];
  if (qa) l.push('[PRUEBAS] Este reporte es de la hoja de PRUEBAS.', '');
  l.push('CERERÍA CASA BELÉN · Reporte del corte');
  l.push(fechaHoraLarga(d.apertura) + ' — ' + fechaHoraLarga(d.cierre), '');
  l.push('ALERTAS');
  if (d.alertas.length) d.alertas.forEach(function (a) { l.push('• ' + a); });
  else l.push('Sin alertas.');
  l.push('', 'VENTAS', cuantos(c.ventas, 'venta', 'ventas') + ' · Total vendido ' + dinero(c.total));
  l.push('Efectivo: ' + dinero(c.efectivo), 'Tarjeta: ' + dinero(c.tarjeta), 'Transferencia: ' + dinero(c.transferencia));
  l.push('', 'PRODUCTOS MÁS VENDIDOS');
  if (!d.productos.length) l.push('Sin ventas.');
  d.productos.slice(0, LIMITE_PRODUCTOS_REPORTE).forEach(function (p) {
    l.push(p.cantidad + ' × ' + p.nombre + ' — ' + dinero(p.importe));
  });
  if (d.productos.length > LIMITE_PRODUCTOS_REPORTE) {
    l.push('y ' + cuantos(d.productos.length - LIMITE_PRODUCTOS_REPORTE, 'producto más', 'productos más'));
  }
  l.push('', 'GASTOS');
  if (!d.gastos.length) l.push('Sin gastos.');
  d.gastos.forEach(function (g) {
    l.push(g.concepto + (g.nota ? ' (' + g.nota + ')' : '') + ' — ' + dinero(g.monto));
  });
  if (d.gastos.length) l.push('Total de gastos: ' + dinero(c.gastos));
  l.push('', 'CORTE');
  renglonesDelCorte(c).forEach(function (r) { l.push(r[0] + ': ' + r[1]); });
  l.push('', 'POR REABASTECER');
  if (!d.reabastecer.length) l.push('Nada por reabastecer.');
  d.reabastecer.forEach(function (r) {
    l.push(r.nombre + ' — quedan ' + cantidadConUnidad(r.existencia, r.unidad) +
      ' (mínimo ' + cantidadConUnidad(r.minimo, r.unidad) + ')');
  });
  l.push('', 'Abrir la hoja: ' + d.url);
  return l.join('\n');
}

var COLOR = {
  fondo: '#FAF6EF', tarjeta: '#FDFAF5', linea: '#E4D9C4', texto: '#2C1810', suave: '#6B5B4E',
  marca: '#A9511F', avisoFondo: '#F7EACB', avisoTexto: '#6B4C14', bienFondo: '#E3E9DD', bienTexto: '#3A4533',
  malo: '#A63D2F',
};

function htmlDelReporte(d, qa) {
  var c = d.corte;
  var e = escaparHtml;
  var seccion = function (titulo, contenido) {
    return '<h2 style="margin:28px 0 8px;font-size:16px;color:' + COLOR.texto + '">' + e(titulo) + '</h2>' + contenido;
  };
  var tabla = function (renglones) {
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">' +
      renglones.map(function (r) {
        var fuerte = r[2] ? 'font-weight:bold;' : '';
        return '<tr><td style="padding:6px 0;border-bottom:1px solid ' + COLOR.linea + ';' + fuerte + '">' + r[0] +
          '</td><td align="right" style="padding:6px 0 6px 12px;border-bottom:1px solid ' + COLOR.linea + ';' +
          'white-space:nowrap;' + fuerte + '">' + r[1] + '</td></tr>';
      }).join('') + '</table>';
  };
  var parrafo = function (t) { return '<p style="margin:0;color:' + COLOR.suave + '">' + e(t) + '</p>'; };

  var h = [];
  h.push('<div style="background:' + COLOR.fondo + ';padding:24px 12px;font-family:Arial,Helvetica,sans-serif;' +
    'font-size:14px;line-height:1.45;color:' + COLOR.texto + '">');
  h.push('<div style="max-width:600px;margin:0 auto;background:' + COLOR.tarjeta + ';border:1px solid ' +
    COLOR.linea + ';border-radius:16px;padding:24px">');
  if (qa) {
    h.push('<p style="margin:0 0 16px;padding:8px 12px;border-radius:8px;background:' + COLOR.avisoFondo +
      ';color:' + COLOR.avisoTexto + ';font-weight:bold">PRUEBAS · Este reporte es de la hoja de pruebas.</p>');
  }
  h.push('<p style="margin:0;letter-spacing:2px;font-size:12px;color:' + COLOR.suave + '">CERERÍA CASA BELÉN</p>');
  h.push('<h1 style="margin:4px 0 4px;font-size:22px">Reporte del corte</h1>');
  h.push(parrafo(fechaHoraLarga(d.apertura) + ' — ' + fechaHoraLarga(d.cierre)));

  if (d.alertas.length) {
    h.push('<div style="margin-top:20px;padding:12px 16px;border-radius:12px;background:' + COLOR.avisoFondo +
      ';color:' + COLOR.avisoTexto + '"><p style="margin:0 0 6px;font-weight:bold">Alertas</p><ul style="margin:0;' +
      'padding-left:20px">' + d.alertas.map(function (a) { return '<li style="margin:2px 0">' + e(a) + '</li>'; })
      .join('') + '</ul></div>');
  } else {
    h.push('<p style="margin:20px 0 0;padding:12px 16px;border-radius:12px;background:' + COLOR.bienFondo +
      ';color:' + COLOR.bienTexto + '">Sin alertas.</p>');
  }

  h.push(seccion('Ventas', tabla([
    [e(cuantos(c.ventas, 'venta', 'ventas')), ''],
    ['Efectivo', e(dinero(c.efectivo))],
    ['Tarjeta', e(dinero(c.tarjeta))],
    ['Transferencia', e(dinero(c.transferencia))],
    ['Total vendido', e(dinero(c.total)), true],
  ])));

  var productos = d.productos.slice(0, LIMITE_PRODUCTOS_REPORTE).map(function (p) {
    return [e(p.cantidad + ' × ' + p.nombre), e(dinero(p.importe))];
  });
  h.push(seccion('Productos más vendidos', productos.length ? tabla(productos) : parrafo('Sin ventas.')));
  if (d.productos.length > LIMITE_PRODUCTOS_REPORTE) {
    h.push('<p style="margin:6px 0 0;color:' + COLOR.suave + '">y ' +
      e(cuantos(d.productos.length - LIMITE_PRODUCTOS_REPORTE, 'producto más', 'productos más')) + '</p>');
  }

  var gastos = d.gastos.map(function (g) {
    return [e(g.concepto) + (g.nota ? ' <span style="color:' + COLOR.suave + '">(' + e(g.nota) + ')</span>' : ''),
      e(dinero(g.monto))];
  });
  if (gastos.length) gastos.push(['Total de gastos', e(dinero(c.gastos)), true]);
  h.push(seccion('Gastos', gastos.length ? tabla(gastos) : parrafo('Sin gastos.')));

  var corte = renglonesDelCorte(c).map(function (r) { return [e(r[0]), e(r[1]), r[2]]; });
  if (c.diferencia !== 0) {
    var ultimo = corte[corte.length - 1];
    ultimo[1] = '<span style="color:' + (c.diferencia < 0 ? COLOR.malo : COLOR.bienTexto) + '">' + ultimo[1] + '</span>';
  }
  h.push(seccion('Corte', tabla(corte)));

  var reabastecer = d.reabastecer.map(function (r) {
    return [e(r.nombre) + '<br><span style="color:' + COLOR.suave + ';font-size:12px">mínimo ' +
      e(cantidadConUnidad(r.minimo, r.unidad)) + '</span>', 'quedan ' + e(cantidadConUnidad(r.existencia, r.unidad))];
  });
  h.push(seccion('Por reabastecer', reabastecer.length ? tabla(reabastecer) : parrafo('Nada por reabastecer.')));

  h.push('<p style="margin:28px 0 0;text-align:center"><a href="' + e(d.url) + '" style="display:inline-block;' +
    'padding:12px 24px;border-radius:12px;background:' + COLOR.marca + ';color:#ffffff;font-weight:bold;' +
    'text-decoration:none">Abrir la hoja</a></p>');
  h.push('</div><p style="max-width:600px;margin:12px auto 0;text-align:center;font-size:12px;color:' + COLOR.suave +
    '">Reporte automático del punto de venta de Cerería Casa Belén.</p></div>');
  return h.join('');
}

// ---- Formato ----

function partesDeFecha(fecha) {
  var d = Utilities.formatDate(fecha, ZONA_HORARIA, 'yyyy-MM-dd').split('-');
  var anio = Number(d[0]);
  var mes = Number(d[1]);
  var dia = Number(d[2]);
  return { anio: anio, mes: mes, dia: dia, semana: new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() };
}

/** «1 dic», «27 nov – 1 dic» o, si cambia el año, «30 dic 2026 – 2 ene 2027». */
function periodoCorto(desde, hasta) {
  var a = partesDeFecha(desde);
  var b = partesDeFecha(hasta);
  var corta = function (p, conAnio) { return p.dia + ' ' + MESES_CORTOS[p.mes - 1] + (conAnio ? ' ' + p.anio : ''); };
  if (a.anio === b.anio && a.mes === b.mes && a.dia === b.dia) return corta(a, false);
  var conAnio = a.anio !== b.anio;
  return corta(a, conAnio) + ' – ' + corta(b, conAnio);
}

/** «vie 27 nov, 3:49 p. m.» */
function fechaHoraLarga(fecha) {
  var p = partesDeFecha(fecha);
  return DIAS_CORTOS[p.semana] + ' ' + p.dia + ' ' + MESES_CORTOS[p.mes - 1] + ', ' + horaCorta(fecha);
}

/** Centavos → «$1,292», «$1,292.50» o «-$20» (como la app). */
function dinero(centavosValor) {
  var c = Math.abs(Math.round(centavosValor));
  var resto = c % 100;
  return (centavosValor < 0 && c ? '-' : '') + '$' + conMiles(Math.floor(c / 100)) +
    (resto ? '.' + (resto < 10 ? '0' : '') + resto : '');
}

/** «$0», «+$20» (sobrante) o «-$20» (faltante). */
function diferenciaCorta(centavosValor) {
  return (centavosValor > 0 ? '+' : '') + dinero(centavosValor);
}

function textoDiferencia(centavosValor) {
  if (centavosValor === 0) return 'Sin diferencia';
  return (centavosValor < 0 ? 'Faltante de ' : 'Sobrante de ') + dinero(Math.abs(centavosValor));
}

/** «3 piezas», «1 pieza», «1.5 kg», «500 g». */
function cantidadConUnidad(n, unidad) {
  if (unidad === 'g' && Math.abs(n) >= 1000) return numeroConMiles(redondear(n / 1000)) + ' kg';
  if (unidad === 'pieza') return numeroConMiles(n) + (Math.abs(n) === 1 ? ' pieza' : ' piezas');
  return numeroConMiles(n) + ' ' + unidad;
}

function numeroConMiles(n) {
  var partes = String(redondear(Math.abs(n))).split('.');
  return (n < 0 ? '-' : '') + conMiles(Number(partes[0])) + (partes[1] ? '.' + partes[1] : '');
}

function conMiles(entero) {
  return String(entero).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** «1 venta», «4 ventas». */
function cuantos(n, singular, plural) {
  return n + ' ' + (n === 1 ? singular : plural);
}

function conVariante(nombre, variante) {
  return texto(nombre) + (texto(variante) ? ' · ' + texto(variante) : '');
}

function centavosDe(valor) {
  var n = Number(valor);
  return isFinite(n) ? centavos(n) : 0;
}

/** Fecha leída de una celda (también si viene de otro contexto, como en las pruebas). */
function esFechaDeHoja(valor) {
  return Object.prototype.toString.call(valor) === '[object Date]' && !isNaN(valor.getTime());
}

function mensajeDe(e) {
  return String((e && e.message) || e).slice(0, 300);
}

/**
 * Por qué no salió un correo, para la tablet y la hoja. Sin el permiso de
 * correo (nunca se autorizó, o se desmarcó en la pantalla de permisos de
 * Google) Google contesta en inglés o español con la dirección del permiso:
 * se cambia por lo que hay que hacer.
 */
function motivoDeCorreo(e) {
  var m = mensajeDe(e);
  if (m.indexOf('script.send_mail') >= 0) {
    return 'falta autorizar el envío de correo. En la hoja, usa Casa Belén → Enviar reporte del último corte ' +
      'y, en la ventana de Google, marca todos los permisos (también el de enviar correo).';
  }
  return m;
}

// ===========================================================================
// Vinculación
// ===========================================================================

function entornoDeLaHoja() {
  return PropertiesService.getScriptProperties().getProperty(PROP.entorno) || '';
}

function claveDeLaTablet(crearSiFalta) {
  var props = PropertiesService.getScriptProperties();
  var clave = props.getProperty(PROP.clave);
  if (!clave && crearSiFalta) {
    clave = nuevaClave();
    props.setProperty(PROP.clave, clave);
  }
  return clave || '';
}

function nuevaClave() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

/**
 * La URL /exec que pegó la persona (Casa Belén → Vincular tablet la pide la
 * primera vez). No se usa ScriptApp.getService().getUrl(): puede regresar la
 * dirección de otra implementación que no responde.
 */
function urlDelScript() {
  var guardada = PropertiesService.getScriptProperties().getProperty(PROP.urlScript);
  return esUrlScript(guardada) ? guardada : '';
}

function esUrlScript(url) {
  return /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/.test(String(url));
}

/** Enlace que abre la app en la tablet y la deja vinculada a esta hoja. */
function enlaceDeVinculacion(entorno, urlScript, clave) {
  return URL_APP[entorno] + '#/vincular?u=' + encodeURIComponent(urlScript) + '&c=' + encodeURIComponent(clave);
}

// ===========================================================================
// Ayudantes
// ===========================================================================

function hoja(clave) {
  var h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TABLAS[clave].nombre);
  if (!h) throw new Error('Falta la pestaña «' + TABLAS[clave].nombre + '»: usa Casa Belén → Preparar hoja');
  return h;
}

/** Renglones de datos (sin encabezado), con el ancho de columnas de la tabla. */
function leerTabla(clave) {
  var h = hoja(clave);
  var n = h.getLastRow() - 1;
  var columnas = TABLAS[clave].columnas.length;
  return { hoja: h, filas: n > 0 ? h.getRange(2, 1, n, columnas).getValues() : [] };
}

function idsDe(clave, columna) {
  var ids = {};
  leerTabla(clave).filas.forEach(function (f) {
    var id = texto(f[columna]);
    if (id) ids[id] = true;
  });
  return ids;
}

/**
 * Agrega renglones al final (y más renglones a la pestaña si ya no caben).
 * El texto que viene de la tablet pasa antes por celda().
 */
function escribirFilas(h, filas) {
  if (!filas.length) return;
  var inicio = h.getLastRow() + 1;
  var fin = inicio + filas.length - 1;
  var maximo = h.getMaxRows();
  if (fin > maximo) h.insertRowsAfter(maximo, fin - maximo);
  h.getRange(inicio, 1, filas.length, filas[0].length).setValues(filas);
}

/** Texto limpio de una celda o de lo que manda la tablet. */
function texto(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor).trim();
}

/**
 * Texto para escribir en una celda, con ' al inicio: la hoja lo guarda tal
 * cual. Sin esto, «=…» se ejecutaría como fórmula y «1/2» o «007» se
 * convertirían en fecha o número.
 */
function celda(valor) {
  var t = texto(valor);
  return t === '' ? '' : "'" + t;
}

/** Número de una celda: null si está vacía, NaN si no es número. */
function numero(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  if (typeof valor === 'number') return valor;
  var t = String(valor).replace(/[$,\s]/g, '');
  return t === '' ? null : Number(t);
}

function normalizar(valor) {
  return String(valor === null || valor === undefined ? '' : valor)
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Igual que en la app (src/data/catalogo.ts): «Aromas 30 ml» → «aromas-30-ml». */
function slug(valor) {
  return normalizar(valor).replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

function centavos(pesosValor) { return Math.round(pesosValor * 100); }
function pesos(centavosValor) { return Math.round(centavosValor) / 100; }
function redondear(n) { return Math.round(n * 1000) / 1000; }
function lista(valor) { return Array.isArray(valor) ? valor : []; }
function esEntero(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }
function esFecha(n) { return esEntero(n) && n > 1600000000000; }
function esId(v) { return typeof v === 'string' && v.length > 0 && v.length <= 100; }
function idSeguro(o) { return o && esId(o.id) ? o.id : ''; }
function error(pestana, fila, mensaje) { return { pestana: pestana, fila: fila, mensaje: mensaje }; }

function escaparHtml(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Compara sin cortar en el primer carácter distinto. */
function igualesSeguro(a, b) {
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
