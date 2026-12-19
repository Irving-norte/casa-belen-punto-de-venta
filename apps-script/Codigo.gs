/**
 * Cerería Casa Belén — Punto de venta
 * Apps Script de la hoja de inventario (fase 2).
 *
 *  - Menú «Casa Belén» en la hoja: preparar la hoja, registrar entradas,
 *    conteos y traspasos de bodega, revisar productos y vincular la tablet.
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
 *  - La bodega es aparte: pestañas Bodega, Movimientos bodega, Traspasos y
 *    Equivalencias. La tablet nunca las ve. Un traspaso resta de la bodega y
 *    suma en la tienda (Movimientos) en un solo paso; la pestaña Equivalencias
 *    dice cuánto material de bodega lleva cada pieza (30 ml, 3 g…).
 *  - La casilla (☐) del encabezado de Existencias, Bodega y Traspasos hace lo
 *    mismo que el menú «Registrar entradas, conteos y traspasos», para usarla
 *    desde el celular (donde los menús no aparecen). Necesita un disparador
 *    instalable: Casa Belén → Activar casilla de registro, una vez desde la PC.
 *  - Catálogo desde la app (protocolo 3): la tablet, con internet, agrega y edita
 *    productos (pestaña Productos), cuenta existencias de la tienda y cambia sus
 *    Mínimos. «Artículo» y «Descuenta» se quedan en la hoja. La columna
 *    «Actualizado» de Productos guarda cuándo se tocó cada renglón (la llena el
 *    script al guardar desde la app y el disparador onEdit al editar a mano):
 *    así la app avisa si el producto cambió en la hoja desde que se abrió.
 *  - Apartados (pedidos con anticipo): la tablet sube el apartado, sus abonos
 *    y la venta de la entrega; la hoja los guarda en Apartados y Abonos de
 *    apartados. «Producción» y «Notas» de Apartados las escribe la dueña en la
 *    hoja y nunca se pisan. El teléfono del cliente sube solo a Apartados.
 */

/**
 * Versión más nueva del protocolo con la tablet. La hoja acepta también la 1
 * (la app de antes de los apartados) y la 2 (antes del catálogo en la app) y
 * contesta con la versión que recibe, así el script se puede publicar ANTES
 * de actualizar la app. El protocolo 3 agrega las acciones «catalogo»,
 * «producto», «inventario» y «existencias».
 */
var VERSION_PROTOCOLO = 3;
var VERSIONES_ACEPTADAS = [1, 2, 3];
/** Versión de la petición que se está atendiendo (cada llamada a doPost empieza de nuevo). */
var versionDeLaPeticion = VERSION_PROTOCOLO;
/**
 * Qué versión del script contesta. Abrir la URL /exec en el navegador la
 * muestra: si no es la que se acaba de pegar, falta publicar una Nueva
 * versión en la implementación que usa la tablet. Cámbiala en cada cambio.
 */
var REVISION_SCRIPT = '2026-12-19 · catálogo en la app';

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
 * Unidades de medida que la bodega sabe convertir. Solo dentro de la misma
 * familia: peso con peso y volumen con volumen (litros a kilos depende de la
 * densidad de cada material y nunca se adivina).
 */
var MEDIDAS = {
  g: { familia: 'peso', valor: 1 },
  kg: { familia: 'peso', valor: 1000 },
  ml: { familia: 'volumen', valor: 1 },
  l: { familia: 'volumen', valor: 1000 },
};
/** Unidad con la que se da de alta en Bodega un material nuevo, según la medida de su equivalencia. */
var UNIDAD_DE_BODEGA_POR_FAMILIA = { peso: 'g', volumen: 'ml' };
var UNIDADES_DE_BODEGA = ['g', 'kg', 'ml', 'l', 'pieza', 'm'];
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
  confirmarConteos: 'CASILLA_CONFIRMAR_CONTEOS',
  ultimaCasilla: 'CASILLA_ULTIMO_REGISTRO',
};

var TABLAS = {
  productos: {
    nombre: 'Productos',
    columnas: ['ID', 'Categoría', 'Nombre', 'Precio General', 'Precio Alumno', 'Precio mínimo',
      'Precio máximo', 'Variantes', 'Artículo', 'Descuenta', 'Activo', 'Actualizado'],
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
      'Transferencia', 'Cambio', 'Subida', 'Anticipo aplicado'],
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
      'Diferencia', 'Subido', 'Reporte enviado', 'Anticipos efectivo', 'Anticipos tarjeta',
      'Anticipos transferencia', 'Anticipo aplicado', 'Anticipos retenidos'],
  },
  // ---- Apartados (pedidos con anticipo) ----
  apartados: {
    nombre: 'Apartados',
    columnas: ['ID', 'Folio', 'Creado', 'Caja', 'Título', 'Descripción', 'Cliente', 'Teléfono',
      'Precio acordado', 'Anticipos', 'Saldo', 'Fecha de entrega', 'Estado', 'Entregado', 'Venta',
      'Motivo de cancelación', 'Subido', 'Producción', 'Notas'],
  },
  abonos: {
    nombre: 'Abonos de apartados',
    columnas: ['ID', 'Apartado', 'Folio', 'Fecha', 'Caja', 'Forma', 'Monto', 'Referencia', 'Subido'],
  },
  // ---- Bodega (la tablet no la usa) ----
  bodega: {
    nombre: 'Bodega',
    columnas: ['Artículo', 'Unidad', 'Existencia', 'Mínimo', 'Estado', 'Entrada', 'Conteo', 'Nota'],
  },
  movBodega: {
    nombre: 'Movimientos bodega',
    columnas: ['ID', 'Fecha', 'Tipo', 'Artículo', 'Cantidad', 'Unidad', 'Referencia', 'Nota'],
  },
  traspasos: {
    nombre: 'Traspasos',
    columnas: ['Categoría', 'Producto', 'Variante', 'Cantidad', 'Nota', 'Estado', 'Registrado', 'ID'],
  },
  equivalencias: {
    nombre: 'Equivalencias',
    columnas: ['Categoría', 'Producto', 'Artículo de bodega', 'Cantidad por pieza', 'Nota'],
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

/** Columnas de Ventas y Cortes que llegaron con los apartados (base 0). Las hojas viejas las reciben solas. */
var COLUMNA_ANTICIPO_VENTA = 12;
var COLUMNA_ANTICIPOS = 15;
/** Índice (base 0) de «Actualizado» en Productos (columna L). */
var COLUMNA_ACTUALIZADO = 11;
/** Apartados: columnas que escribe la tablet (A:Q) y las dos que escribe la dueña. */
var COLUMNA_APARTADO_SUBIDO = 16;
var COLUMNA_PRODUCCION = 17;
var COLUMNA_NOTAS = 18;
var ESTADO_APARTADO = { abierto: 'Abierto', entregado: 'Entregado', cancelado: 'Cancelado' };
var PRODUCCION = { enProduccion: 'En producción', listo: 'Listo' };
/** Las líneas de la venta de una entrega («Pedido A-0007: …») no son productos de la tienda: no mueven existencias. */
var PREFIJO_LINEA_PEDIDO = 'apartado:';

/** Orden de las pestañas en la hoja. */
/** Acciones del protocolo 3 que atiende atenderCatalogo. */
var ACCIONES_DE_CATALOGO = ['catalogo', 'producto', 'inventario', 'existencias'];
var LIMITE_NOMBRE_PRODUCTO = 80;
var LIMITE_NOMBRE_VARIANTE = 40;
var LIMITE_VARIANTES = 30;
var LIMITE_OPERACIONES = 200;
var PREFIJO_NOTA_CONTEO = 'Conteo: ';

var ORDEN_TABLAS = ['productos', 'categorias', 'existencias', 'movimientos', 'ventas', 'detalle',
  'pagos', 'gastos', 'cortes', 'apartados', 'abonos', 'bodega', 'traspasos', 'equivalencias', 'movBodega'];

/** Pestañas que solo escribe la tablet o el menú: se protegen con advertencia. */
var TABLAS_AUTOMATICAS = ['movimientos', 'ventas', 'detalle', 'pagos', 'gastos', 'cortes', 'movBodega'];

/** «Anticipo» es lo que ya se había pagado de un apartado y se aplica a la venta de la entrega. */
var FORMAS_PAGO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', anticipo: 'Anticipo' };
var TIPOS_CLIENTE = { general: 'General', alumno: 'Alumno' };

// ===========================================================================
// Menú
// ===========================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Casa Belén')
    .addItem('Registrar entradas, conteos y traspasos', 'menuRegistrarEntradasYConteos')
    .addItem('Revisar productos', 'menuRevisarProductos')
    .addItem('Enviar reporte del último corte', 'menuEnviarReporte')
    .addSeparator()
    .addItem('Vincular tablet', 'menuVincularTablet')
    .addItem('Cambiar clave de la tablet', 'menuCambiarClave')
    .addItem('Cambiar dirección del script', 'menuCambiarUrlScript')
    .addSeparator()
    .addItem('Activar casilla de registro', 'menuActivarCasilla')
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
  // Orden: lo que llega a la bodega, lo que pasa a la tienda y, al final, la
  // tienda (un conteo de tienda debe contar también lo recién traspasado).
  var todo = registrarTodo();
  var b = todo.bodega;
  var tr = todo.traspasos;
  var r = todo.tienda;

  var partes = [];
  partes.push('TIENDA');
  partes.push(r.entradas + (r.entradas === 1 ? ' entrada registrada' : ' entradas registradas'));
  partes.push(r.ajustes + (r.ajustes === 1 ? ' conteo con diferencia' : ' conteos con diferencia') +
    ' (se registró el ajuste)');
  if (r.sinDiferencia) partes.push(r.sinDiferencia + ' conteos sin diferencia');
  if (r.convertidas) {
    partes.push(r.convertidas + (r.convertidas === 1 ? ' renglón cambió' : ' renglones cambiaron') +
      ' de unidad (g ↔ kg): lo que había y su Mínimo se convirtieron');
  }
  if (b) {
    partes.push('');
    partes.push('BODEGA');
    partes.push(b.entradas + (b.entradas === 1 ? ' entrada registrada' : ' entradas registradas') + ', ' +
      b.ajustes + (b.ajustes === 1 ? ' conteo con diferencia' : ' conteos con diferencia') +
      (b.sinDiferencia ? ', ' + b.sinDiferencia + ' sin diferencia' : ''));
    if (b.convertidas) {
      partes.push(b.convertidas + (b.convertidas === 1 ? ' artículo cambió' : ' artículos cambiaron') +
        ' de unidad: lo que había y su Mínimo se convirtieron');
    }
    partes.push(tr.registrados + (tr.registrados === 1 ? ' traspaso registrado' : ' traspasos registrados') +
      ' (bodega → tienda)');
    if (tr.negativos.length) {
      partes.push('Bodega quedó en negativo: ' + tr.negativos.join(', ') +
        '. Falta una entrada o un conteo de bodega.');
    }
  } else {
    partes.push('');
    partes.push('Falta Casa Belén → Preparar hoja para activar la bodega.');
  }
  var texto = partes.join('\n');
  var errores = r.errores.map(function (e) { return '• Tienda, renglón ' + e.fila + ': ' + e.mensaje; });
  if (b) {
    errores = errores.concat(
      b.errores.map(function (e) { return '• Bodega, renglón ' + e.fila + ': ' + e.mensaje; }),
      tr.errores.map(function (e) { return '• Traspasos, renglón ' + e.fila + ': ' + e.mensaje; }));
  }
  if (errores.length) {
    texto += '\n\nNo se registraron (se quedaron en la hoja):\n' + errores.join('\n');
  }
  ui.alert('Entradas, conteos y traspasos', texto, ui.ButtonSet.OK);
}

/**
 * Lo mismo que hace el menú, en el orden de siempre: lo que llega a la bodega,
 * lo que pasa a la tienda y, al final, la tienda (un conteo de tienda debe
 * contar también lo recién traspasado). Sin bodega preparada, solo la tienda.
 */
function registrarTodo() {
  var conBodega = hayBodega();
  var bodega = conBodega ? registrarBodega() : null;
  var traspasos = conBodega ? registrarTraspasos() : null;
  var tienda = registrarEntradasYConteos();
  return { conBodega: conBodega, bodega: bodega, traspasos: traspasos, tienda: tienda };
}

// ===========================================================================
// Casilla de registro
// ===========================================================================
//
// En el celular los menús de Apps Script no aparecen, pero un disparador
// instalable de edición sí corre. Cada pestaña de captura (Existencias, Bodega
// y Traspasos) tiene una casilla en el encabezado, que está congelado y por eso
// siempre se ve; a su lado, el resultado del último registro (tocando la celda
// se lee completo). Marcarla hace lo mismo que el menú.

var PESTANAS_CON_CASILLA = ['existencias', 'bodega', 'traspasos'];
var TEXTO_CASILLA = '☐ Marca la casilla para registrar lo que capturaste (Entrada, Conteo y Traspasos).';
/** Con conteos de tienda, la primera marca avisa y la segunda (dentro de este tiempo) registra. */
var ESPERA_CONFIRMACION_MS = 10 * 60 * 1000;
/** Una segunda marca sin nada nuevo, tan pronto, no borra el resultado bueno que ya se ve. */
var ESPERA_DOBLE_MARCA_MS = 60 * 1000;
var ERRORES_VISIBLES_EN_CASILLA = 3;

/** La casilla va justo después de las columnas de la pestaña; el resultado, a su lado. */
function columnaDeCasilla(clave) {
  return TABLAS[clave].columnas.length + 1;
}

function claveDeCasilla(nombrePestana, columna) {
  for (var i = 0; i < PESTANAS_CON_CASILLA.length; i++) {
    var clave = PESTANAS_CON_CASILLA[i];
    if (TABLAS[clave].nombre === nombrePestana && columnaDeCasilla(clave) === columna) return clave;
  }
  return '';
}

/** Pone (o repone) las casillas y sus resultados. Se repite sin problema. */
function darFormatoDeCasillas() {
  PESTANAS_CON_CASILLA.forEach(function (clave) {
    var h = hoja(clave);
    var columna = columnaDeCasilla(clave);
    var casilla = h.getRange(1, columna);
    casilla.setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
    casilla.setValue(false);
    casilla.setBackground('#E3E9DD').setHorizontalAlignment('center');
    casilla.setNote(
      'Casilla de registro: márcala para registrar lo capturado, igual que Casa Belén → Registrar entradas, ' +
        'conteos y traspasos. Sirve desde el celular. Si no pasa nada, falta Casa Belén → Activar casilla de ' +
        'registro (una vez, desde la PC).',
    );
    var resultado = h.getRange(1, columna + 1);
    if (texto(resultado.getValue()) === '') resultado.setValue(TEXTO_CASILLA);
    resultado.setFontStyle('italic').setVerticalAlignment('middle');
    h.setColumnWidth(columna, 48);
    h.setColumnWidth(columna + 1, 460);
  });
}

/** Crea el disparador de edición (una sola vez). */
function activarCasilla() {
  var hay = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'alMarcarCasilla';
  });
  if (hay) return { nuevo: false };
  ScriptApp.newTrigger('alMarcarCasilla')
    .forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet())
    .onEdit()
    .create();
  return { nuevo: true };
}

function menuActivarCasilla() {
  var ui = SpreadsheetApp.getUi();
  if (!entornoDeLaHoja()) return ui.alert('Primero usa Casa Belén → Preparar hoja.');
  var r = activarCasilla();
  ui.alert(
    'Casilla de registro',
    (r.nuevo ? 'Listo: la casilla ya funciona.' : 'La casilla ya estaba activada.') +
      '\n\nEstá en el encabezado de Existencias, Bodega y Traspasos (la celda con ☐ después de la última ' +
      'columna). Escribe Entrada, Conteo o Traspasos y márcala: hace lo mismo que Casa Belén → Registrar ' +
      'entradas, conteos y traspasos, y en la celda de al lado dice qué se registró.\n\n' +
      'Si la hoja se copia, el disparador no se copia: hay que volver a activarla.',
    ui.ButtonSet.OK,
  );
}

/**
 * Disparador instalable de edición. Solo actúa si lo que se editó es UNA
 * casilla de registro y quedó marcada; la desmarca enseguida, así un doble
 * toque o un reintento no registran dos veces (además, lo registrado se limpia).
 */
function alMarcarCasilla(e) {
  if (!e || !e.range) return;
  var r = e.range;
  if (r.getRow() !== 1 || r.getNumRows() !== 1 || r.getNumColumns() !== 1) return;
  var h = r.getSheet();
  if (!claveDeCasilla(h.getName(), r.getColumn())) return;
  if (r.getValue() !== true) return;

  r.setValue(false);
  var resultado = h.getRange(1, r.getColumn() + 1);
  var previo = resultado.getValue();
  try {
    if (!entornoDeLaHoja()) {
      resultado.setValue('⚠ Falta Casa Belén → Preparar hoja (desde la PC).');
      return;
    }
    resultado.setValue('⏳ Registrando…');
    SpreadsheetApp.flush();
    var mensaje = registrarDesdeCasilla(new Date());
    resultado.setValue(mensaje === null ? previo : mensaje);
  } catch (err) {
    resultado.setValue('⚠ No se pudo registrar: ' + mensajeDe(err) + ' Lo capturado sigue en la hoja.');
  }
}

/**
 * Registra todo y regresa lo que se escribe junto a la casilla (null = no hay
 * nada nuevo que decir). Con conteos de tienda pendientes pide una segunda
 * marca, como el menú pide confirmar: ahí podría ser que una venta de la tablet
 * aún no suba y se descontara dos veces.
 */
function registrarDesdeCasilla(ahora) {
  var props = PropertiesService.getScriptProperties();
  if (avisoDeConteo(ahora)) {
    var pedido = Number(props.getProperty(PROP.confirmarConteos));
    if (!pedido || ahora.getTime() - pedido > ESPERA_CONFIRMACION_MS) {
      props.setProperty(PROP.confirmarConteos, String(ahora.getTime()));
      return avisoCortoDeConteo(ahora);
    }
  }
  props.setProperty(PROP.confirmarConteos, '0');

  var resumen = resumenDeRegistro(registrarTodo(), ahora);
  var ultima = Number(props.getProperty(PROP.ultimaCasilla));
  if (resumen.vacio) {
    if (ultima && ahora.getTime() - ultima < ESPERA_DOBLE_MARCA_MS) return null;
  } else {
    props.setProperty(PROP.ultimaCasilla, String(ahora.getTime()));
  }
  return resumen.texto;
}

function avisoCortoDeConteo(ahora) {
  var ultima = Number(PropertiesService.getScriptProperties().getProperty(PROP.ultimaSincronizacion));
  var cuando = ultima
    ? 'La tablet se sincronizó ' + describirMomento(new Date(ultima), ahora) + '.'
    : 'La tablet aún no se ha sincronizado.';
  return '⚠ Hay conteos de tienda. ' + cuando + ' Si vendió algo sin subir, espera «Hoja al día» en la ' +
    'tablet. Para registrar, marca la casilla otra vez en los próximos 10 min (no se registró nada).';
}

/** Una línea para la celda de al lado de la casilla. */
function resumenDeRegistro(todo, ahora) {
  var r = todo.tienda;
  var b = todo.bodega;
  var tr = todo.traspasos;
  var partes = [];

  var tienda = [];
  if (r.entradas) tienda.push(cuantos(r.entradas, 'entrada', 'entradas'));
  if (r.ajustes + r.sinDiferencia) tienda.push(cuantos(r.ajustes + r.sinDiferencia, 'conteo', 'conteos'));
  if (r.convertidas) tienda.push(cuantos(r.convertidas, 'unidad convertida', 'unidades convertidas'));
  if (tienda.length) partes.push('Tienda: ' + tienda.join(', '));

  if (b) {
    var bodega = [];
    if (b.entradas) bodega.push(cuantos(b.entradas, 'entrada', 'entradas'));
    if (b.ajustes + b.sinDiferencia) bodega.push(cuantos(b.ajustes + b.sinDiferencia, 'conteo', 'conteos'));
    if (b.convertidas) bodega.push(cuantos(b.convertidas, 'unidad convertida', 'unidades convertidas'));
    if (bodega.length) partes.push('Bodega: ' + bodega.join(', '));
  }
  if (tr && tr.registrados) partes.push(cuantos(tr.registrados, 'traspaso', 'traspasos'));

  var avisos = [];
  if (tr && tr.negativos.length) avisos.push('Bodega en negativo: ' + tr.negativos.join(', '));

  var errores = r.errores.map(function (e) { return 'Tienda fila ' + e.fila + ': ' + e.mensaje; });
  if (b) {
    errores = errores.concat(
      b.errores.map(function (e) { return 'Bodega fila ' + e.fila + ': ' + e.mensaje; }),
      tr.errores.map(function (e) { return 'Traspasos fila ' + e.fila + ': ' + e.mensaje; }));
  }

  var hora = horaCorta(ahora);
  var vacio = !partes.length && !avisos.length && !errores.length;
  if (vacio) return { vacio: true, texto: 'Sin nada que registrar · ' + hora };

  var texto = (errores.length || avisos.length ? '⚠ ' : '✔ ') + hora;
  if (partes.length) texto += ' · Registrado: ' + partes.join(' · ');
  if (avisos.length) texto += ' · ' + avisos.join(' · ');
  if (errores.length) {
    texto += ' · No se registró: ' + errores.slice(0, ERRORES_VISIBLES_EN_CASILLA).join('; ');
    if (errores.length > ERRORES_VISIBLES_EN_CASILLA) {
      texto += ' (y ' + (errores.length - ERRORES_VISIBLES_EN_CASILLA) + ' más; el menú de la PC los muestra todos)';
    }
  }
  return { vacio: false, texto: texto };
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
  versionDeLaPeticion = VERSION_PROTOCOLO;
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
  if (VERSIONES_ACEPTADAS.indexOf(p.version) === -1) {
    return fallo('version', 'La app y la hoja usan versiones distintas: actualiza el script de la hoja');
  }
  versionDeLaPeticion = p.version;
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
    version: p.version,
    entorno: entorno,
    hoja: SpreadsheetApp.getActiveSpreadsheet().getName(),
  };

  if (p.accion === 'estado') return base;
  if (p.accion === 'sincronizar') return conCandado(function () { return sincronizar(p.datos || {}, base); });
  if (ACCIONES_DE_CATALOGO.indexOf(p.accion) >= 0) {
    if (p.version < 3) return fallo('version', 'Esta acción necesita la app más nueva (protocolo 3)');
    return conCandado(function () { return atenderCatalogo(p.accion, p.datos || {}, base); });
  }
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
  asegurarColumnasNuevas();
  // Antes de descontar ventas: si cambiaron una Unidad (g ↔ kg), lo que ya
  // había pasa a la unidad nueva.
  convertirCambiosDeUnidad(ahora);
  var unidades = unidadesPorClave();

  var ventas = registrarVentas(lista(datos.ventas), catalogo, unidades, ahora);
  // Apartados después de las ventas (la entrega apunta a su venta) y los
  // abonos después de los apartados (cada abono apunta a su apartado).
  // (La app de protocolo 1 no sabe de apartados: si mandara algo, no se guarda.)
  var apartados = registrarApartados(base.version >= 2 ? lista(datos.apartados) : [], ahora);
  var abonos = registrarAbonos(base.version >= 2 ? lista(datos.abonos) : [], ahora);
  recalcularApartados(apartados.tocados.concat(abonos.tocados));
  var gastos = registrarGastos(lista(datos.gastos), ahora);
  var cortes = registrarCortes(lista(datos.cajas), ahora);
  // Además de las cajas que acaba de subir, la tablet pregunta por el
  // reporte de su último corte mientras no sepa si ya salió.
  var consultados = lista(datos.reportes).filter(esId).slice(0, 10);
  var reportes = procesarReportes(cortes.aceptados.concat(consultados));
  PropertiesService.getScriptProperties().setProperty(PROP.ultimaSincronizacion, String(Date.now()));

  var respuesta = Object.assign({}, base, {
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
  // Lo de los apartados solo va a la app que ya lo entiende (protocolo 2).
  if (base.version >= 2) {
    respuesta.aceptados.apartados = apartados.aceptados;
    respuesta.aceptados.abonos = abonos.aceptados;
    respuesta.rechazados = respuesta.rechazados.concat(apartados.rechazados, abonos.rechazados);
    respuesta.apartados = produccionDeApartados();
  }
  return respuesta;
}

function respuestaJson(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}

function fallo(error, mensaje) {
  return { ok: false, version: versionDeLaPeticion, error: error, mensaje: mensaje };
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
  sembrarBodegaInicial();
  darFormato(libro);
  asegurarColumnasNuevas();

  var catalogo = construirCatalogo();
  asegurarExistencias(catalogo);
  asegurarBodega(catalogo);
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
    productos: { 'D2:G': FORMATO_DINERO, 'J2:J': '0.###', 'L2:L': FORMATO_FECHA },
    existencias: { 'E2:F': '#,##0.###', 'H2:I': '#,##0.###' },
    movimientos: { 'B2:B': FORMATO_FECHA, 'G2:G': '#,##0.###' },
    ventas: { 'C2:C': FORMATO_FECHA, 'G2:K': FORMATO_DINERO, 'L2:L': FORMATO_FECHA, 'M2:M': FORMATO_DINERO },
    detalle: { 'C2:C': FORMATO_FECHA, 'I2:J': FORMATO_DINERO },
    pagos: { 'C2:C': FORMATO_FECHA, 'E2:E': FORMATO_DINERO },
    gastos: { 'B2:B': FORMATO_FECHA, 'E2:E': FORMATO_DINERO, 'G2:G': FORMATO_FECHA },
    cortes: { 'B2:C': FORMATO_FECHA, 'D2:D': FORMATO_DINERO, 'F2:K': FORMATO_DINERO,
      'L2:M': FORMATO_DINERO, 'N2:O': FORMATO_FECHA, 'P2:T': FORMATO_DINERO },
    apartados: { 'C2:C': FORMATO_FECHA, 'I2:K': FORMATO_DINERO, 'L2:L': FORMATO_FECHA, 'N2:N': FORMATO_FECHA,
      'Q2:Q': FORMATO_FECHA },
    abonos: { 'D2:D': FORMATO_FECHA, 'G2:G': FORMATO_DINERO, 'I2:I': FORMATO_FECHA },
    bodega: { 'C2:D': '#,##0.###' },
    movBodega: { 'B2:B': FORMATO_FECHA, 'E2:E': '#,##0.###' },
    traspasos: { 'D2:D': '#,##0.###', 'G2:G': FORMATO_FECHA },
    // «30 ml», «3 g»: que la hoja los deje como texto.
    equivalencias: { 'D2:D': '@' },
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
  productos.getRange('L1').setNote(
    'Actualizado: cuándo se tocó este renglón. Lo llena solo el script (al guardar desde la app) y el ' +
      'disparador de edición (al escribir aquí). No lo cambies: la app lo usa para avisar si un producto ' +
      'cambió en la hoja.',
  );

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
  darFormatoDeBodega(categorias);
  darFormatoDeCasillas();
  darFormatoDeApartados();
}

function darFormatoDeBodega(categorias) {
  var bodega = hoja('bodega');
  bodega.getRange('A1').setNote(
    'Artículo: el material tal como lo cuentas en la bodega (p. ej. «Olimpia», «Aroma Lavanda»). ' +
      'Si agregas uno, escribe también su Unidad y usa Casa Belén → Registrar entradas, conteos y traspasos.',
  );
  bodega.getRange('B1').setNote(
    'Unidad en que se cuenta (g, kg, ml, l, pieza o m). Si la cambias de g a kg (o ml a l), lo que había se convierte solo.',
  );
  bodega.getRange('D1').setNote('Mínimo: si la existencia llega a este número, Estado dice «Reabastecer».');
  bodega.getRange('F1').setNote(
    'Entrada: lo que llegó a la bodega. Puede llevar unidad: «1 kg», «250 ml», «½ l». Sin unidad va en la Unidad del renglón.',
  );
  bodega.getRange('G1').setNote(
    'Conteo: lo que contaste físicamente en la bodega. El script registra la diferencia como ajuste. ' +
      'Nunca toca la existencia de la tienda.',
  );
  bodega.getRange('B2:B').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(UNIDADES_DE_BODEGA, true).setAllowInvalid(false).build(),
  );

  var traspasos = hoja('traspasos');
  traspasos.hideColumns(8);
  traspasos.getRange('A1').setNote(
    'Traspaso: material que pasa de la bodega a la tienda. Llena Producto (o Artículo, p. ej. «Soya APF»), ' +
      'Variante si el producto la tiene (un color), y Cantidad en la unidad de la TIENDA (piezas, kg o metros). ' +
      'Categoría solo si el nombre se repite (p. ej. «Lavanda» en Aromas 30 ml y en Aromas ¼ L). ' +
      'Luego usa Casa Belén → Registrar entradas, conteos y traspasos.',
  );
  traspasos.getRange('F1').setNote(
    'Lo llena el script. «Registrado» no se vuelve a registrar; «No se registró» dice qué corregir y se reintenta.',
  );
  traspasos.getRange('A2:A').setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInRange(categorias.getRange('B2:B'), true)
      .setAllowInvalid(false)
      .setHelpText('Elige una categoría de la pestaña Categorías (solo si el nombre del producto se repite)')
      .build(),
  );
  traspasos.getRange('D2:D').setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireNumberGreaterThanOrEqualTo(0)
      .setAllowInvalid(false)
      .setHelpText('Cuántas piezas (o kg o metros) pasaron a la tienda')
      .build(),
  );

  var equivalencias = hoja('equivalencias');
  equivalencias.getRange('A1').setNote(
    'Cuánto material de bodega lleva cada pieza de la tienda. Escribe el Producto, o solo la Categoría para ' +
      'aplicarlo a todos sus productos (p. ej. Aromas 30 ml = 30 ml). Un producto con renglón propio gana sobre su categoría.',
  );
  equivalencias.getRange('C1').setNote(
    'Artículo de bodega: puede llevar {producto} y {variante} (p. ej. «Aroma {producto}»). ' +
      'Vacío = el nombre del producto. Ceras y otros artículos que se pasan igual (kg → kg) no necesitan renglón.',
  );
  equivalencias.getRange('D1').setNote(
    'Cantidad por pieza: SIEMPRE con unidad (g, kg, ml o l): «30 ml», «3 g», «¼ l». ' +
      'Peso con peso y volumen con volumen: no se convierten litros a kilos.',
  );
  equivalencias.getRange('A2:A').setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInRange(categorias.getRange('B2:B'), true)
      .setAllowInvalid(false)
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
  protegerApartados();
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

/**
 * «kg», «Kg», «kilos»… → 'kg'; «g», «gr», «gramos»… → 'g'; «ml», «mililitros»
 * → 'ml'; «l», «L», «litros» → 'l'; otra cosa → null.
 */
function unidadDeMedida(valor) {
  var u = normalizar(valor).replace(/[\s.]/g, '');
  if (/^(kg|kgs|kilo|kilos|kilogramo|kilogramos)$/.test(u)) return 'kg';
  if (/^(g|gr|grs|gramo|gramos)$/.test(u)) return 'g';
  if (/^(ml|mls|mililitro|mililitros)$/.test(u)) return 'ml';
  if (/^(l|lt|lts|litro|litros)$/.test(u)) return 'l';
  return null;
}

/** Lo mismo, pero solo peso (kg o g): es lo que usan las existencias de la tienda. */
function unidadDePeso(valor) {
  var u = unidadDeMedida(valor);
  return u === 'g' || u === 'kg' ? u : null;
}

/** Convierte una cantidad entre unidades de medida; null si son de familias distintas o desconocidas. */
function convertirMedida(cantidad, de, a) {
  if (!MEDIDAS[de] || !MEDIDAS[a] || MEDIDAS[de].familia !== MEDIDAS[a].familia) return null;
  return cantidad * MEDIDAS[de].valor / MEDIDAS[a].valor;
}

/**
 * Una cantidad con unidad de medida opcional: «30 ml», «½ kg», «1,5 l», «250»,
 * o un número. null si la celda está vacía; cantidad NaN si no se entiende.
 */
function leerMedida(valor) {
  if (valor === null || valor === undefined || texto(valor) === '') return null;
  if (typeof valor === 'number') return { cantidad: valor, unidad: null };
  var t = normalizar(valor).replace(/(\d*)\s*([½¼¾])/g, function (_, entero, fraccion) {
    return String((entero ? Number(entero) : 0) + FRACCIONES[fraccion]);
  });
  var m = /^([\d.,]+)\s*([a-z.\s]*)$/.exec(t);
  if (!m) return { cantidad: NaN, unidad: null };
  var cantidad = numeroConComa(m[1]);
  var u = m[2].replace(/[\s.]/g, '');
  if (!u) return { cantidad: cantidad, unidad: null };
  var unidad = unidadDeMedida(u);
  return unidad ? { cantidad: cantidad, unidad: unidad } : { cantidad: NaN, unidad: null };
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
// Catálogo desde la app (protocolo 3)
// ===========================================================================
//
// La tablet, con internet, lee y edita Productos, cuenta las existencias de la
// tienda y cambia sus Mínimos. Todo pasa bajo el candado y con las mismas
// reglas que la hoja (leerPrecio, categorías que existan, etc.). Lo que la
// tablet no toca: Artículo y Descuenta (se ven, no se editan), la bodega y el
// borrado de productos (se desactivan con Activo = No).

function atenderCatalogo(accion, datos, base) {
  if (accion === 'catalogo') return Object.assign({}, base, leerCatalogoParaLaApp());
  if (accion === 'producto') return guardarProductoDeLaApp(datos, base);
  if (accion === 'inventario') return Object.assign({}, base, { inventario: inventarioDeLaHoja() });
  return registrarExistenciasDeLaApp(datos, base);
}

/**
 * Sello «Actualizado» de una celda, en milisegundos (null si está vacía o no
 * es una fecha). Se compara en segundos: la hoja guarda la fecha con menos
 * precisión que un milisegundo.
 */
function selloDeCelda(valor) {
  return esFechaDeHoja(valor) ? valor.getTime() : null;
}

function mismoSello(a, b) {
  var segundos = function (v) { return v === null || v === undefined || isNaN(Number(v)) ? 0 : Math.floor(Number(v) / 1000); };
  return segundos(a) === segundos(b);
}

function listaDeVariantes(valor) {
  return texto(valor).split(',').map(texto).filter(function (v, j, todas) {
    return v && todas.indexOf(v) === j;
  });
}

/** Un renglón de Productos como lo ve la app (activo o no, con o sin error). */
function productoParaLaApp(f, categoriaPorNombre) {
  var p = {
    id: texto(f[0]),
    nombre: texto(f[2]),
    categoriaId: categoriaPorNombre[normalizar(f[1])] || '',
    activo: normalizar(f[10]) !== 'no',
    variantes: listaDeVariantes(f[7]),
    articulo: texto(f[8]),
    descuenta: texto(f[9]),
    actualizado: selloDeCelda(f[COLUMNA_ACTUALIZADO]),
  };
  var precio = leerPrecio(f);
  if (precio.error) p.error = precio.error;
  else p.precio = precio.precio;
  if (!p.categoriaId) p.error = 'la categoría «' + texto(f[1]) + '» no existe en Categorías';
  return p;
}

/** Categorías y TODOS los productos (también los inactivos y los que tienen error). */
function leerCatalogoParaLaApp() {
  var catalogo = construirCatalogo(); // también completa los ID que falten
  var porNombre = {};
  catalogo.categorias.forEach(function (c) { porNombre[normalizar(c.nombre)] = c.id; });
  var productos = [];
  leerTabla('productos').filas.forEach(function (f) {
    if (!texto(f[0]) || !texto(f[2])) return;
    productos.push(productoParaLaApp(f, porNombre));
  });
  return { categorias: catalogo.categorias, productos: productos, errores: catalogo.errores };
}

/** Precio de la app (centavos) → renglón de la hoja (pesos) o un mensaje de error. */
function precioDeLaApp(precio) {
  if (!precio || typeof precio !== 'object') return { error: 'Falta el precio' };
  var cs = function (n) { return esEntero(n) && n >= 0 ? n : null; };
  if (precio.tipo === 'fijo') {
    var general = cs(precio.centavos);
    if (general === null || general <= 0) return { error: 'Falta el precio' };
    return { columnas: [pesos(general), '', '', ''] };
  }
  if (precio.tipo === 'tarifas') {
    var g = cs(precio.general);
    var a = cs(precio.alumno);
    if (g === null || g <= 0) return { error: 'Falta el precio general' };
    if (a === null || a <= 0) return { error: 'Falta el precio alumno' };
    if (a === g) return { error: 'El precio alumno es igual al general: usa precio fijo' };
    return { columnas: [pesos(g), pesos(a), '', ''] };
  }
  if (precio.tipo === 'variable') {
    var min = cs(precio.minimo);
    var max = cs(precio.maximo);
    if (min === null || min <= 0) return { error: 'Falta el precio mínimo' };
    if (max === null || max <= 0) return { error: 'Falta el precio máximo' };
    if (max < min) {
      return { error: 'El precio máximo (' + dinero(max) + ') debe ser mayor que el mínimo (' + dinero(min) + ')' };
    }
    return { columnas: ['', '', pesos(min), pesos(max)] };
  }
  return { error: 'Tipo de precio desconocido' };
}

/**
 * Crea (sin `id`) o edita (con `id`) un producto. Edición: `esperado` es el
 * «Actualizado» que la app tenía al abrir el producto; si en la hoja es otro,
 * contesta error «conflicto» con la versión actual, salvo que llegue
 * `forzar: true` (gana la última edición). Una creación repetida (mismo
 * nombre en la categoría) se rechaza.
 */
function guardarProductoDeLaApp(d, base) {
  var errorDe = function (mensaje) { return fallo('producto', mensaje); };
  if (!d || typeof d !== 'object') return errorDe('Faltan los datos del producto');
  var nombre = texto(d.nombre);
  if (!nombre) return errorDe('Falta el nombre');
  if (nombre.length > LIMITE_NOMBRE_PRODUCTO) {
    return errorDe('El nombre es demasiado largo (máximo ' + LIMITE_NOMBRE_PRODUCTO + ' letras)');
  }
  var catalogo = construirCatalogo(); // completa los ID que falten antes de buscar
  var categoria = catalogo.categorias.filter(function (c) { return c.id === d.categoriaId; })[0];
  if (!categoria) return errorDe('Elige una categoría que exista');

  var variantes = [];
  var vistas = {};
  var mala = null;
  lista(d.variantes).forEach(function (v) {
    var t = texto(v);
    if (!t || mala) return;
    if (t.indexOf(',') >= 0) mala = 'Una variante no puede llevar coma: «' + t + '»';
    else if (t.length > LIMITE_NOMBRE_VARIANTE) mala = 'La variante «' + t.slice(0, 20) + '…» es demasiado larga';
    else if (vistas[normalizar(t)]) mala = 'La variante «' + t + '» está repetida';
    vistas[normalizar(t)] = true;
    variantes.push(t);
  });
  if (mala) return errorDe(mala);
  if (variantes.length > LIMITE_VARIANTES) return errorDe('Demasiadas variantes (máximo ' + LIMITE_VARIANTES + ')');

  var precio = precioDeLaApp(d.precio);
  if (precio.error) return errorDe(precio.error);
  var activo = d.activo !== false;

  var t = leerTabla('productos');
  var editando = d.id !== undefined && d.id !== null && d.id !== '';
  var indice = -1;
  if (editando) {
    t.filas.forEach(function (f, i) { if (texto(f[0]) === texto(d.id)) indice = i; });
    if (indice < 0) return fallo('no-existe', 'Ese producto ya no está en la hoja');
  }
  var repetido = t.filas.some(function (f, i) {
    return i !== indice && normalizar(f[2]) === normalizar(nombre) && normalizar(f[1]) === normalizar(categoria.nombre);
  });
  if (repetido) return errorDe('Ya existe «' + nombre + '» en ' + categoria.nombre);

  var porNombre = {};
  catalogo.categorias.forEach(function (c) { porNombre[normalizar(c.nombre)] = c.id; });
  var ahora = new Date();
  var idFinal;
  if (editando) {
    var fila = t.filas[indice];
    var actual = selloDeCelda(fila[COLUMNA_ACTUALIZADO]);
    if (d.forzar !== true && !mismoSello(actual, d.esperado)) {
      return Object.assign({}, fallo('conflicto', 'Este producto cambió en la hoja'), {
        producto: productoParaLaApp(fila, porNombre),
      });
    }
    idFinal = texto(fila[0]);
    var numFila = indice + 2;
    t.hoja.getRange(numFila, 2, 1, 7).setValues([[celda(categoria.nombre), celda(nombre)].concat(precio.columnas, [celda(variantes.join(', '))])]);
    t.hoja.getRange(numFila, 11, 1, 2).setValues([[activo ? 'Sí' : 'No', ahora]]);
  } else {
    var usados = {};
    t.filas.forEach(function (f) { usados[texto(f[0])] = true; });
    var raiz = slug(categoria.id + '-' + nombre) || 'producto';
    idFinal = raiz;
    for (var n = 2; usados[idFinal]; n++) idFinal = raiz + '-' + n;
    escribirFilas(t.hoja, [[idFinal, celda(categoria.nombre), celda(nombre)].concat(
      precio.columnas, [celda(variantes.join(', ')), '', '', activo ? 'Sí' : 'No', ahora])]);
  }

  // Un producto nuevo (o con variantes nuevas) estrena renglones en Existencias.
  var nuevas = asegurarExistencias(construirCatalogo());
  var leido = leerCatalogoParaLaApp();
  var producto = leido.productos.filter(function (p) { return p.id === idFinal; })[0];
  return Object.assign({}, base, {
    producto: producto,
    categorias: leido.categorias,
    productos: leido.productos,
    existenciasNuevas: nuevas,
  });
}

/** Fecha (ms) del último conteo de cada clave: el último Ajuste cuya nota empieza con «Conteo: ». */
function ultimosConteos() {
  var ultimos = {};
  leerTabla('movimientos').filas.forEach(function (f) {
    if (normalizar(f[2]) !== 'ajuste' || texto(f[9]).indexOf(PREFIJO_NOTA_CONTEO) !== 0) return;
    var clave = texto(f[3]);
    var cuando = selloDeCelda(f[1]);
    if (!clave || cuando === null) return;
    if (!ultimos[clave] || cuando > ultimos[clave]) ultimos[clave] = cuando;
  });
  return ultimos;
}

/**
 * Un renglón por cada renglón de Existencias. `existencia` es null mientras
 * no haya ningún movimiento («sin contar»: la hoja no sabe cuánto hay, no es 0).
 */
function inventarioDeLaHoja() {
  var sumas = sumasDeMovimientos();
  var conteos = ultimosConteos();
  var filas = [];
  leerTabla('existencias').filas.forEach(function (f) {
    var clave = texto(f[0]);
    if (!clave) return;
    var minimo = numero(f[5]);
    filas.push({
      clave: clave,
      nombre: texto(f[1]),
      variante: texto(f[2]),
      unidad: unidadDe(f[3]),
      existencia: Object.prototype.hasOwnProperty.call(sumas, clave) ? redondear(sumas[clave]) : null,
      minimo: minimo === null || isNaN(minimo) ? null : minimo,
      ultimoConteo: conteos[clave] || null,
    });
  });
  return filas;
}

/**
 * Registra entradas y conteos de la tienda y cambia Mínimos. Cada operación
 * lleva un ID (el ID de su movimiento): si la tablet la manda dos veces, la
 * segunda se da por buena sin duplicarla. Las que no pasan se rechazan una
 * por una, con su motivo, sin detener a las demás.
 *
 *   operaciones: [{ id, clave, tipo: 'entrada' | 'conteo', cantidad, nota? }]
 *   minimos:     [{ clave, minimo: número ≥ 0 | null }]   (null = sin mínimo)
 */
function registrarExistenciasDeLaApp(datos, base) {
  var ahora = new Date();
  // Si cambiaron una Unidad (g ↔ kg), antes se convierte lo que había.
  convertirCambiosDeUnidad(ahora);
  var t = leerTabla('existencias');
  var porClave = {};
  t.filas.forEach(function (f, i) {
    var clave = texto(f[0]);
    if (clave) porClave[clave] = { f: f, fila: i + 2 };
  });
  var sumas = sumasDeMovimientos();
  var usados = idsDe('movimientos', 0);
  var aceptadas = [];
  var minimosAceptados = [];
  var rechazados = [];
  var movimientos = [];

  lista(datos.operaciones).slice(0, LIMITE_OPERACIONES).forEach(function (o) {
    var id = idSeguro(o);
    var rechazar = function (motivo) { rechazados.push({ tipo: 'operacion', id: id, motivo: motivo }); };
    if (!id) return rechazar('falta el ID de la operación');
    if (usados[id]) return aceptadas.push(id); // ya estaba registrada
    var destino = porClave[texto(o.clave)];
    if (!destino) return rechazar('esa existencia ya no está en la hoja');
    var cantidad = o.cantidad;
    if (typeof cantidad !== 'number' || !isFinite(cantidad) || Math.abs(cantidad) > 1000000000) {
      return rechazar('la cantidad no es un número válido');
    }
    var nota = texto(o.nota).slice(0, 200);
    var clave = texto(o.clave);
    var f = destino.f;
    var mov = function (tipo, cant, notaMov) {
      return [id, ahora, tipo, celda(clave), celda(f[1]), celda(f[2]), redondear(cant), unidadDe(f[3]), 'Tablet', celda(notaMov)];
    };
    if (o.tipo === 'entrada') {
      if (cantidad <= 0) return rechazar('la entrada debe ser mayor a cero');
      movimientos.push(mov('Entrada', cantidad, nota));
      sumas[clave] = (sumas[clave] || 0) + cantidad;
    } else if (o.tipo === 'conteo') {
      if (cantidad < 0) return rechazar('el conteo no puede ser negativo');
      var diferencia = redondear(cantidad - (sumas[clave] || 0));
      movimientos.push(mov('Ajuste', diferencia, PREFIJO_NOTA_CONTEO + cantidad + (nota ? ' · ' + nota : '')));
      sumas[clave] = cantidad;
    } else {
      return rechazar('tipo de operación desconocido');
    }
    usados[id] = true;
    aceptadas.push(id);
  });

  lista(datos.minimos).slice(0, LIMITE_OPERACIONES).forEach(function (m) {
    var clave = texto(m && m.clave);
    var rechazar = function (motivo) { rechazados.push({ tipo: 'minimo', id: clave, motivo: motivo }); };
    var destino = porClave[clave];
    if (!destino) return rechazar('esa existencia ya no está en la hoja');
    var valor = m.minimo;
    if (valor !== null && (typeof valor !== 'number' || !isFinite(valor) || valor < 0 || valor > 1000000000)) {
      return rechazar('el mínimo debe ser un número mayor o igual a cero (o vacío)');
    }
    t.hoja.getRange(destino.fila, 6).setValues([[valor === null ? '' : redondear(valor)]]);
    minimosAceptados.push(clave);
  });

  escribirFilas(hoja('movimientos'), movimientos);
  repararFormulasExistencias();
  return Object.assign({}, base, {
    aceptados: { operaciones: aceptadas, minimos: minimosAceptados },
    rechazados: rechazados,
    inventario: inventarioDeLaHoja(),
  });
}

/**
 * Disparador simple de edición (se activa solo, sin instalarlo): al escribir a
 * mano en Productos (columnas A a K) pone la hora en «Actualizado», para que
 * la app sepa que el producto cambió. Las ediciones que hace el propio script
 * no lo disparan: esas ponen su sello directamente.
 */
function onEdit(e) {
  try {
    if (!e || !e.range) return;
    var h = e.range.getSheet();
    if (h.getName() !== TABLAS.productos.nombre) return;
    var primera = Math.max(e.range.getRow(), 2);
    var ultima = Math.min(e.range.getRow() + e.range.getNumRows() - 1, h.getLastRow());
    if (ultima < primera || e.range.getColumn() > COLUMNA_ACTUALIZADO) return;
    var ahora = new Date();
    var datos = h.getRange(primera, 1, ultima - primera + 1, 3).getValues();
    h.getRange(primera, COLUMNA_ACTUALIZADO + 1, datos.length, 1).setValues(datos.map(function (f) {
      return [texto(f[0]) || texto(f[2]) ? ahora : ''];
    }));
  } catch (err) {
    console.error(err);
  }
}

// ===========================================================================
// Bodega y traspasos
// ===========================================================================
//
// Pestañas: Bodega (existencias y mínimos), Movimientos bodega (lo que las
// mueve), Traspasos (lo que pasa de la bodega a la tienda) y Equivalencias
// (cuánto material de bodega lleva cada pieza de la tienda). Es independiente
// de Existencias y Movimientos: la tablet nunca las ve.
//
// Existencia de bodega = suma de Movimientos bodega, igual que en la tienda:
// Entrada suma, Conteo registra un ajuste y Traspaso resta. Un traspaso
// escribe sus dos mitades (resta en bodega, suma en tienda) en la misma
// corrida, bajo el mismo candado.

/**
 * Lo que trae una hoja nueva en Equivalencias y las unidades con que se da de
 * alta cada material en Bodega. Es lo que Irving describió el 2026-12-10. Lo
 * que dice «escribe…» queda vacío a propósito: el traspaso avisa que falta, en
 * vez de adivinar. Las ceras no llevan renglón: se pasan igual (kg → kg).
 */
var BODEGA_INICIAL = (function () {
  var unidades = {};
  var equivalencias = [];
  var material = function (nombre, unidad) { unidades[normalizar(nombre)] = unidad; };

  // Aromas: llegan en cuartos de 250 ml y se envasan en 30 ml y en cuarto.
  [['Aromas 30 ml', '30 ml', 'Frasco de 30 ml'], ['Temporada 30 ml', '30 ml', 'Frasco de 30 ml'],
    ['Aromas ¼ L', '250 ml', 'Frasco de cuarto'], ['Temporada ¼ L', '250 ml', 'Frasco de cuarto']]
    .forEach(function (a) { equivalencias.push([a[0], '', 'Aroma {producto}', a[1], a[2]]); });

  // Olimpia, estearina, ácido esteárico y protector UV: llegan en kilos, bolsas de 25 g.
  [['Olimpia 25 g', 'Olimpia', '25 g', 'Llega en kilos'],
    ['Estearina 25 g', 'Estearina', '25 g', 'Llega en kilos'],
    ['Ácido esteárico', 'Ácido esteárico', '25 g', 'Llega en kilos'],
    ['Protector UV 10 g', 'Protector UV', '',
      'Llega en kilos. Confirma la cantidad: el producto se llama «10 g» y la bolsa se contó de 25 g. Escríbela.']]
    .forEach(function (e) {
      equivalencias.push(['Extras', e[0], e[1], e[2], e[3]]);
      material(e[1], 'kg');
    });

  // Pigmentos: líquido en cuartos (botecitos de 10 ml); polvo y micas en cuartos de kilo.
  equivalencias.push(['Pigmentos', 'Pigmento líquido 10 ml', 'Pigmento líquido {variante}', '10 ml', 'Llega en cuartos']);
  equivalencias.push(['Pigmentos', 'Pigmento líquido negro 10 ml', 'Pigmento líquido negro', '10 ml', 'Llega en cuartos']);
  equivalencias.push(['Pigmentos', 'Pigmento en polvo 3 g', 'Pigmento en polvo', '3 g', 'Llega en cuartos de kilo']);
  equivalencias.push(['Pigmentos', 'Pigmento en polvo 10 g', 'Pigmento en polvo', '10 g', 'Llega en cuartos de kilo']);
  material('Pigmento en polvo', 'g');
  ['Mica dorada', 'Mica tornasol', 'Mica nude'].forEach(function (m) {
    equivalencias.push(['Pigmentos', m, m, '3 g', 'Llega en cuartos']);
    material(m, 'g');
  });

  // Pabilo: llega en carretes por peso y se vende por metro; ficha botón: llega por peso y se vende en bolsas.
  var carrete = 'Llega en carretes por peso. Escribe cuánto pesa 1 metro (p. ej. «2 g»).';
  ['Pabilo #8', 'Pabilo #10', 'Pabilo #11', 'Pabilo #14', 'Pabilo #16', 'Pabilo #18', 'Pabilo #20',
    'Pabilo #22', 'Pabilo #24', 'Pabilo #26', 'Pabilo #32', 'Mecha de algodón',
    'Pabilo con alma de plomo #12', 'Pabilo con alma de plomo #18'].forEach(function (a) {
    equivalencias.push(['Pabilos', a + ' (metro)', a, '', carrete]);
    material(a, 'kg');
  });
  equivalencias.push(['Pabilos', 'Ficha botón', 'Ficha botón', '',
    'Llega por peso. Escribe cuánto pesa cada bolsa (p. ej. «50 g»).']);
  material('Ficha botón', 'kg');

  return { unidades: unidades, equivalencias: equivalencias };
})();

/** true si la hoja ya tiene las cuatro pestañas de la bodega (si no, falta Preparar hoja). */
function hayBodega() {
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  return ['bodega', 'movBodega', 'traspasos', 'equivalencias'].every(function (clave) {
    return !!libro.getSheetByName(TABLAS[clave].nombre);
  });
}

/** Equivalencias de una hoja nueva (solo si la pestaña está vacía: después es de la tienda). */
function sembrarBodegaInicial() {
  var h = hoja('equivalencias');
  if (h.getLastRow() >= 2) return;
  escribirFilas(h, BODEGA_INICIAL.equivalencias.map(function (f) {
    return f.map(function (v) { return celda(v); });
  }));
}

/** Renglones de Equivalencias (sin los vacíos). */
function leerEquivalencias() {
  var reglas = [];
  leerTabla('equivalencias').filas.forEach(function (f, i) {
    if (!texto(f[0]) && !texto(f[1]) && !texto(f[2]) && texto(f[3]) === '') return;
    reglas.push({ fila: i + 2, categoria: texto(f[0]), producto: texto(f[1]), articulo: texto(f[2]), cantidad: f[3] });
  });
  return reglas;
}

function variantesDe(p) {
  return p.variantes && p.variantes.length ? p.variantes : [''];
}

/** «Aroma {producto}» → «Aroma Lavanda». Vacío: el nombre del producto (con su variante, si tiene). */
function nombreDeBodega(plantilla, p, variante) {
  var t = texto(plantilla) || '{producto}' + (variante ? ' {variante}' : '');
  return texto(t.replace(/\{producto\}/gi, p.nombre).replace(/\{variante\}/gi, variante));
}

/**
 * De dónde sale y cuánto gasta de la bodega una pieza (o un kg, o un metro)
 * de este producto. Regresa null si no hay equivalencia, o
 *   { articulo, cantidad: { cantidad, unidad } | null, error?, fila?, automatica?, unidadTienda? }.
 * Gana el renglón del producto sobre el de su categoría. Sin renglón, un
 * artículo que la tienda cuenta en kg o g (las ceras) sale de la bodega con el
 * mismo nombre y la misma medida.
 */
function reglaDeBodega(p, variante, reglas, catalogo, unidades) {
  var categoria = normalizar(catalogo.nombreCategoria[p.categoriaId]);
  var nombre = normalizar(p.nombre);
  var regla = null;
  reglas.forEach(function (r) {
    if (r.producto && normalizar(r.producto) === nombre && (!r.categoria || normalizar(r.categoria) === categoria)) {
      regla = r;
    }
  });
  if (!regla) {
    reglas.forEach(function (r) {
      if (!r.producto && r.categoria && normalizar(r.categoria) === categoria) regla = r;
    });
  }
  if (!regla) {
    var u = unidades[claveExistencia(p.articulo || p.id, variante)];
    if (p.articulo && MEDIDAS[u]) {
      return { articulo: p.articulo, cantidad: { cantidad: 1, unidad: u }, automatica: true, unidadTienda: u };
    }
    return null;
  }

  var r = { articulo: nombreDeBodega(regla.articulo, p, variante), cantidad: null, fila: regla.fila };
  var leida = leerMedida(regla.cantidad);
  var donde = ' (pestaña Equivalencias, renglón ' + regla.fila + ')';
  if (!leida) r.error = 'falta la «Cantidad por pieza» de «' + p.nombre + '»' + donde;
  else if (isNaN(leida.cantidad) || leida.cantidad <= 0) {
    r.error = 'la «Cantidad por pieza» de «' + p.nombre + '» no se entiende: escribe algo como «30 ml» o «3 g»' + donde;
  } else if (!leida.unidad) {
    r.error = 'la «Cantidad por pieza» de «' + p.nombre + '» necesita unidad, p. ej. «30 ml» o «3 g»' + donde;
  } else r.cantidad = leida;
  return r;
}

/** Unidad con la que se da de alta en Bodega un material nuevo. */
function unidadInicialDeBodega(r) {
  var inicial = BODEGA_INICIAL.unidades[normalizar(r.articulo)];
  if (inicial) return inicial;
  if (r.automatica) return r.unidadTienda;
  if (r.cantidad && MEDIDAS[r.cantidad.unidad]) return UNIDAD_DE_BODEGA_POR_FAMILIA[MEDIDAS[r.cantidad.unidad].familia];
  return UNIDAD_POR_DEFECTO;
}

/** Unidad de un renglón de Bodega: g, kg, ml, l, lo que diga (pieza, m…) o pieza. */
function unidadDeBodega(valor) {
  return unidadDeMedida(valor) || texto(valor) || UNIDAD_POR_DEFECTO;
}

/** Fórmulas de Existencia (columna C) y Estado (columna E) del renglón r de Bodega. */
function formulasDeBodega(r) {
  var movs = "'" + TABLAS.movBodega.nombre + "'";
  return {
    existencia: '=SUMIF(' + movs + '!D:D;A' + r + ';' + movs + '!E:E)',
    estado: '=IF(C' + r + '<0;"Falta registrar";IF(D' + r + '="";"";IF(C' + r + '<=D' + r + ';"Reabastecer";"")))',
  };
}

/**
 * Da de alta en Bodega los materiales que salen de las Equivalencias (y las
 * ceras) y todavía no tienen renglón. No toca los que ya existen ni los que
 * alguien agregó a mano.
 */
function asegurarBodega(catalogo) {
  var h = hoja('bodega');
  var existentes = {};
  leerTabla('bodega').filas.forEach(function (f) {
    if (texto(f[0])) existentes[normalizar(f[0])] = true;
  });
  var reglas = leerEquivalencias();
  var unidades = unidadesPorClave();

  var nuevas = [];
  catalogo.productos.forEach(function (p) {
    variantesDe(p).forEach(function (v) {
      var r = reglaDeBodega(p, v, reglas, catalogo, unidades);
      if (!r || !texto(r.articulo)) return;
      var clave = normalizar(r.articulo);
      if (existentes[clave]) return;
      existentes[clave] = true;
      nuevas.push([r.articulo, unidadInicialDeBodega(r)]);
    });
  });

  if (nuevas.length) {
    var primera = h.getLastRow() + 1;
    escribirFilas(h, nuevas.map(function (n, i) {
      var f = formulasDeBodega(primera + i);
      return [celda(n[0]), n[1], f.existencia, '', f.estado, '', '', ''];
    }));
  }
  repararFormulasBodega();
  return nuevas.length;
}

/** Catálogo al día, Existencias y Bodega con todos sus renglones. */
function prepararBodegaDelCatalogo() {
  var catalogo = construirCatalogo();
  asegurarExistencias(catalogo);
  asegurarBodega(catalogo);
  return catalogo;
}

/** Como repararFormulasExistencias, para los renglones de Bodega que tienen artículo. */
function repararFormulasBodega() {
  var h = hoja('bodega');
  var n = h.getLastRow() - 1;
  if (n < 1) return 0;
  var rango = h.getRange(2, 1, n, 5); // A:E
  var formulas = rango.getFormulas();
  var valores = rango.getValues();
  var malas = 0;
  for (var i = 0; i < n; i++) {
    if (!texto(valores[i][0])) continue;
    var f = formulasDeBodega(i + 2);
    var bien = mismaFormula(formulas[i][2], f.existencia) && typeof valores[i][2] === 'number' &&
      mismaFormula(formulas[i][4], f.estado) && !esError(valores[i][4]);
    if (bien) continue;
    malas++;
    h.getRange(i + 2, 3).setValues([[f.existencia]]);
    h.getRange(i + 2, 5).setValues([[f.estado]]);
  }
  return malas;
}

/** Existencia de bodega por artículo (sin importar mayúsculas ni acentos). */
function sumasDeBodega() {
  var sumas = {};
  leerTabla('movBodega').filas.forEach(function (f) {
    var clave = normalizar(f[3]);
    var cantidad = Number(f[4]);
    if (!clave || texto(f[4]) === '' || isNaN(cantidad)) return;
    sumas[clave] = (sumas[clave] || 0) + cantidad;
  });
  return sumas;
}

/**
 * Como convertirCambiosDeUnidad, para Bodega: si alguien cambió la Unidad de
 * un artículo (g ↔ kg, ml ↔ l), lo que había y su Mínimo pasan a la unidad
 * nueva con un ajuste. De peso a volumen no se convierte.
 */
function convertirCambiosDeUnidadBodega(ahora) {
  var sumas = {};
  var ultima = {};
  leerTabla('movBodega').filas.forEach(function (f) {
    var clave = normalizar(f[3]);
    var cantidad = Number(f[4]);
    if (!clave || texto(f[4]) === '' || isNaN(cantidad)) return;
    sumas[clave] = (sumas[clave] || 0) + cantidad;
    ultima[clave] = unidadDeMedida(f[5]);
  });

  var filas = [];
  var t = leerTabla('bodega');
  t.filas.forEach(function (f, i) {
    var clave = normalizar(f[0]);
    var antes = ultima[clave];
    var ahoraEn = unidadDeMedida(f[1]);
    if (!clave || !antes || !ahoraEn || antes === ahoraEn) return;
    var factor = convertirMedida(1, antes, ahoraEn);
    if (factor === null) return;
    var total = redondear(sumas[clave] || 0);
    var convertido = redondear(total * factor);
    filas.push([Utilities.getUuid(), ahora, 'Ajuste', celda(f[0]), redondear(convertido - total), ahoraEn, 'Hoja',
      'Cambio de unidad: ' + numeroConMiles(total) + ' ' + antes + ' = ' + numeroConMiles(convertido) + ' ' + ahoraEn]);
    var minimo = numero(f[3]);
    if (minimo !== null && !isNaN(minimo)) t.hoja.getRange(i + 2, 4).setValues([[redondear(minimo * factor)]]);
  });
  escribirFilas(hoja('movBodega'), filas);
  return filas.length;
}

/**
 * Una Entrada o un Conteo capturado, en la unidad del renglón. Puede traer su
 * propia unidad («1 kg», «250 ml»): se convierte. null si no hay nada.
 */
function cantidadEnUnidad(leida, unidad) {
  if (!leida) return null;
  if (isNaN(leida.cantidad)) return { error: 'no se entiende la cantidad (un número, o algo como «250 ml»)' };
  if (!leida.unidad) return { cantidad: leida.cantidad };
  var c = convertirMedida(leida.cantidad, leida.unidad, unidad);
  if (c === null) {
    return { error: 'la cantidad está en ' + leida.unidad + ' pero este artículo se cuenta en ' + unidad };
  }
  return { cantidad: redondear(c) };
}

/**
 * Convierte las columnas Entrada y Conteo de Bodega en movimientos y las
 * limpia. Igual que en la tienda: Entrada suma; Conteo registra el ajuste por
 * la diferencia (de 0 si no hubo). Nunca toca la existencia de la tienda.
 */
function registrarBodega() {
  return conCandado(function () {
    var ahora = new Date();
    prepararBodegaDelCatalogo();
    var convertidas = convertirCambiosDeUnidadBodega(ahora);
    var t = leerTabla('bodega');
    var sumas = sumasDeBodega();
    var movimientos = [];
    var errores = [];
    var r = { entradas: 0, ajustes: 0, sinDiferencia: 0, convertidas: convertidas, errores: errores };
    var captura = t.filas.map(function (f) { return [f[5], f[6], f[7]]; });
    var cambio = false;

    t.filas.forEach(function (f, i) {
      var fila = i + 2;
      var articulo = texto(f[0]);
      if (!articulo) return;
      var leidaEntrada = leerMedida(f[5]);
      var leidaConteo = leerMedida(f[6]);
      if (!leidaEntrada && !leidaConteo) return;
      var mal = function (m) { errores.push({ fila: fila, mensaje: articulo + ': ' + m }); };
      if (texto(f[1]) === '') return mal('falta la Unidad (g, kg, ml, l, pieza o m)');
      var unidad = unidadDeBodega(f[1]);
      var entrada = cantidadEnUnidad(leidaEntrada, unidad);
      var conteo = cantidadEnUnidad(leidaConteo, unidad);
      if (entrada && entrada.error) return mal('entrada: ' + entrada.error);
      if (conteo && conteo.error) return mal('conteo: ' + conteo.error);
      if (entrada && entrada.cantidad <= 0) return mal('la entrada debe ser mayor a cero');
      if (conteo && conteo.cantidad < 0) return mal('el conteo no puede ser negativo');

      var clave = normalizar(articulo);
      var nota = texto(f[7]);
      var actual = sumas[clave] || 0;
      var mov = function (tipo, cantidad, notaMov) {
        return [Utilities.getUuid(), ahora, tipo, celda(articulo), redondear(cantidad), unidad, 'Hoja', celda(notaMov)];
      };
      if (entrada) {
        movimientos.push(mov('Entrada', entrada.cantidad, nota));
        actual += entrada.cantidad;
        r.entradas++;
      }
      if (conteo) {
        var diferencia = redondear(conteo.cantidad - actual);
        movimientos.push(mov('Ajuste', diferencia, 'Conteo: ' + numeroConMiles(conteo.cantidad) + (nota ? ' · ' + nota : '')));
        if (diferencia !== 0) r.ajustes++;
        else r.sinDiferencia++;
      }
      sumas[clave] = conteo ? conteo.cantidad : actual;
      captura[i] = ['', '', ''];
      cambio = true;
    });

    escribirFilas(hoja('movBodega'), movimientos);
    if (cambio) t.hoja.getRange(2, 6, captura.length, 3).setValues(captura);
    repararFormulasBodega();
    return r;
  });
}

/**
 * Busca en el catálogo el producto (o artículo, p. ej. «Soya APF») de un
 * traspaso. Regresa { p, variante, clave } (clave = renglón de Existencias de
 * la tienda) o { error }.
 */
function buscarProductoDeTraspaso(nombreBuscado, categoriaBuscada, varianteBuscada, catalogo) {
  var nombre = normalizar(nombreBuscado);
  var categoria = normalizar(categoriaBuscada);
  var variante = normalizar(varianteBuscada);
  var candidatos = catalogo.productos.filter(function (p) {
    if (categoria && normalizar(catalogo.nombreCategoria[p.categoriaId]) !== categoria) return false;
    return normalizar(p.nombre) === nombre || (p.articulo && normalizar(p.articulo) === nombre);
  });
  if (!candidatos.length) {
    return { error: 'no encontré el producto «' + texto(nombreBuscado) + '»' +
      (categoria ? ' en la categoría «' + texto(categoriaBuscada) + '»' : '') + ' (o está inactivo)' };
  }

  var resueltos = [];
  var vistos = {};
  var faltaVariante = null;
  var sinVariante = null;
  candidatos.forEach(function (p) {
    var v = '';
    if (p.variantes && p.variantes.length) {
      if (!variante) return (faltaVariante = faltaVariante || p);
      v = p.variantes.filter(function (x) { return normalizar(x) === variante; })[0];
      if (!v) return (sinVariante = sinVariante || p);
    } else if (variante) {
      return (sinVariante = sinVariante || p);
    }
    var clave = claveExistencia(p.articulo || p.id, v);
    if (vistos[clave]) return;
    vistos[clave] = true;
    resueltos.push({ p: p, variante: v, clave: clave });
  });

  if (!resueltos.length) {
    if (faltaVariante) return { error: '«' + faltaVariante.nombre + '» tiene variantes: escribe cuál (' + faltaVariante.variantes.join(', ') + ')' };
    if (sinVariante && sinVariante.variantes && sinVariante.variantes.length) {
      return { error: '«' + sinVariante.nombre + '» no tiene la variante «' + texto(varianteBuscada) + '» (' + sinVariante.variantes.join(', ') + ')' };
    }
    return { error: '«' + candidatos[0].nombre + '» no tiene variantes: deja la Variante vacía' };
  }
  if (resueltos.length > 1) {
    return { error: 'hay ' + resueltos.length + ' productos llamados «' + texto(nombreBuscado) + '»: escribe también la Categoría' };
  }
  return resueltos[0];
}

/**
 * Registra los renglones de Traspasos que aún no se registran: resta de la
 * bodega lo que gastan las piezas y suma las piezas en la tienda (Movimientos),
 * las dos mitades en la misma corrida. «Registrado» no se vuelve a tocar; un
 * renglón con error se queda con «No se registró: …» y se reintenta.
 */
function registrarTraspasos() {
  return conCandado(function () {
    var ahora = new Date();
    var r = { registrados: 0, negativos: [], errores: [] };
    var t = leerTabla('traspasos');
    var pendientes = [];
    t.filas.forEach(function (f, i) {
      if (/^registrado/i.test(texto(f[5]))) return;
      if (texto(f[1]) === '' && texto(f[3]) === '') return; // renglón vacío (o solo una nota)
      pendientes.push(i);
    });
    if (!pendientes.length) return r;

    var catalogo = prepararBodegaDelCatalogo();
    // Si cambiaron una Unidad (tienda o bodega), primero se convierte lo que había.
    convertirCambiosDeUnidad(ahora);
    convertirCambiosDeUnidadBodega(ahora);

    var unidades = unidadesPorClave();
    var renglonesDeTienda = {};
    leerTabla('existencias').filas.forEach(function (f) {
      renglonesDeTienda[texto(f[0])] = { articulo: texto(f[1]), variante: texto(f[2]) };
    });
    var bodega = {};
    leerTabla('bodega').filas.forEach(function (f) {
      if (texto(f[0])) bodega[normalizar(f[0])] = { articulo: texto(f[0]), unidad: unidadDeBodega(f[1]) };
    });
    var sumas = sumasDeBodega();
    var reglas = leerEquivalencias();
    var movsTienda = [];
    var movsBodega = [];

    pendientes.forEach(function (i) {
      var f = t.filas[i];
      var fila = i + 2;
      var mal = function (m) {
        r.errores.push({ fila: fila, mensaje: m });
        t.hoja.getRange(fila, 6).setValues([['No se registró: ' + m]]);
      };

      if (texto(f[1]) === '') return mal('falta el Producto');
      var cantidad = numero(f[3]);
      if (cantidad === null) return mal('falta la Cantidad');
      if (isNaN(cantidad) || cantidad <= 0) return mal('la Cantidad debe ser un número mayor a cero');
      cantidad = redondear(cantidad);

      var hallado = buscarProductoDeTraspaso(f[1], f[0], f[2], catalogo);
      if (hallado.error) return mal(hallado.error);
      var p = hallado.p;
      var etiqueta = p.nombre + (hallado.variante ? ' · ' + hallado.variante : '');

      var regla = reglaDeBodega(p, hallado.variante, reglas, catalogo, unidades);
      if (!regla) {
        return mal('no hay equivalencia para «' + etiqueta + '»: agrégala en la pestaña Equivalencias');
      }
      if (regla.error) return mal(regla.error);
      var origen = bodega[normalizar(regla.articulo)];
      if (!origen) return mal('«' + regla.articulo + '» no está en la pestaña Bodega: agrégalo (Artículo y Unidad)');

      var gasto = convertirMedida(cantidad * regla.cantidad.cantidad, regla.cantidad.unidad, origen.unidad);
      if (gasto === null) {
        return mal('«' + origen.articulo + '» se cuenta en ' + origen.unidad + ' pero su equivalencia está en ' +
          regla.cantidad.unidad + ': no se pueden mezclar peso y volumen');
      }
      gasto = redondear(gasto);
      if (gasto <= 0) {
        return mal('el gasto de «' + origen.articulo + '» es demasiado chico para ' + origen.unidad +
          ': cuéntalo en una unidad más chica (p. ej. g en vez de kg)');
      }

      var id = Utilities.getUuid();
      var nota = texto(f[4]);
      var detalle = numeroConMiles(cantidad) + ' × ' + etiqueta + (nota ? ' · ' + nota : '');
      var propia = renglonesDeTienda[hallado.clave] || { articulo: p.articulo || p.nombre, variante: hallado.variante };
      movsBodega.push([id + '-bodega', ahora, 'Traspaso', celda(origen.articulo), -gasto, origen.unidad, 'Tienda',
        celda('A tienda: ' + detalle)]);
      movsTienda.push([id, ahora, 'Traspaso', celda(hallado.clave), celda(propia.articulo), celda(propia.variante),
        cantidad, unidades[hallado.clave] || UNIDAD_POR_DEFECTO, 'Bodega', celda(nota)]);

      var clave = normalizar(origen.articulo);
      sumas[clave] = redondear((sumas[clave] || 0) - gasto);
      var estado = 'Registrado: bodega -' + numeroConMiles(gasto) + ' ' + origen.unidad;
      if (sumas[clave] < 0) {
        estado += ' (quedó en ' + numeroConMiles(sumas[clave]) + ': falta una entrada o un conteo)';
        if (r.negativos.indexOf(origen.articulo) < 0) r.negativos.push(origen.articulo);
      }
      t.hoja.getRange(fila, 6, 1, 3).setValues([[estado, ahora, id]]);
      r.registrados++;
    });

    escribirFilas(hoja('movBodega'), movsBodega);
    escribirFilas(hoja('movimientos'), movsTienda);
    repararFormulasExistencias();
    repararFormulasBodega();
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
    var porForma = { efectivo: 0, tarjeta: 0, transferencia: 0, anticipo: 0 };
    v.pagos.forEach(function (p) { porForma[p.forma] += p.monto; });
    var piezas = v.lineas.reduce(function (s, l) { return s + l.cantidad; }, 0);

    filasVentas.push([celda(v.id), v.folio, fecha, celda(v.cajaId), cliente, piezas, pesos(v.total),
      pesos(porForma.efectivo), pesos(porForma.tarjeta), pesos(porForma.transferencia),
      pesos(v.cambio), ahora, pesos(porForma.anticipo)]);

    v.lineas.forEach(function (l, i) {
      filasDetalle.push([celda(v.id), v.folio, fecha, celda(l.productoId), celda(l.nombre),
        celda(catalogo.nombreCategoria[l.categoriaId] || l.categoriaId), celda(l.variante),
        l.cantidad, pesos(l.precioUnitario), pesos(l.precioUnitario * l.cantidad), cliente,
        l.precioCapturado ? 'Sí' : 'No', l.fueraDeRango ? 'Sí' : '']);

      // La línea «Pedido A-0007: …» de una entrega no es un producto de la tienda.
      if (l.productoId.indexOf(PREFIJO_LINEA_PEDIDO) === 0) return;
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
  var conAnticipo = v.pagos.some(function (p) { return p.forma === 'anticipo'; });
  if (conAnticipo && !esId(v.apartadoId)) return 'un pago con anticipo necesita su apartado';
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
    // Los anticipos de apartados son opcionales (la app de antes no los manda).
    var camposAnticipos = ['anticiposEfectivo', 'anticiposTarjeta', 'anticiposTransferencia',
      'anticipoAplicado', 'anticiposRetenidos'];
    var motivo = !c || !esId(c.id) ? 'caja sin ID'
      : !esFecha(c.abiertaEn) || !esFecha(c.cerradaEn) ? 'la caja no está cerrada'
        : !esEntero(c.fondoInicial) ? 'fondo inválido'
          : !k || campos.some(function (n) { return !esEntero(k[n]); }) ? 'corte incompleto'
            : camposAnticipos.some(function (n) { return k[n] !== undefined && (!esEntero(k[n]) || k[n] < 0); })
              ? 'anticipos del corte inválidos' : '';
    if (motivo) return r.rechazados.push({ tipo: 'caja', id: idSeguro(c), motivo: motivo });
    r.aceptados.push(c.id);
    if (yaEstan[c.id]) return;
    yaEstan[c.id] = true;
    filas.push([celda(c.id), new Date(c.abiertaEn), new Date(c.cerradaEn), pesos(c.fondoInicial), k.numeroVentas,
      pesos(k.ventasEfectivo), pesos(k.ventasTarjeta), pesos(k.ventasTransferencia), pesos(k.totalVentas),
      pesos(k.gastos), pesos(k.efectivoEsperado), pesos(k.efectivoContado), pesos(k.diferencia), ahora,
      REPORTE_PENDIENTE, pesos(k.anticiposEfectivo || 0), pesos(k.anticiposTarjeta || 0),
      pesos(k.anticiposTransferencia || 0), pesos(k.anticipoAplicado || 0), pesos(k.anticiposRetenidos || 0)]);
  });
  escribirFilas(hoja('cortes'), filas);
  return r;
}

// ===========================================================================
// Apartados (pedidos con anticipo)
// ===========================================================================

/**
 * Hojas preparadas antes de los apartados no tienen sus pestañas ni las
 * columnas nuevas de Ventas y Cortes: se agregan solas (sin tocar datos).
 */
function asegurarColumnasNuevas() {
  asegurarPestanasDeApartados();
  asegurarColumnaReporte();
  asegurarEncabezados('ventas', COLUMNA_ANTICIPO_VENTA);
  asegurarEncabezados('cortes', COLUMNA_ANTICIPOS);
  asegurarEncabezados('productos', COLUMNA_ACTUALIZADO);
}

/** Pone los encabezados de las columnas de `desde` en adelante que estén vacíos. */
function asegurarEncabezados(clave, desde) {
  var h = hoja(clave);
  var columnas = TABLAS[clave].columnas;
  var encabezado = h.getRange(1, desde + 1, 1, columnas.length - desde);
  var actuales = encabezado.getValues()[0];
  var cambio = false;
  var nuevos = columnas.slice(desde).map(function (nombre, i) {
    if (texto(actuales[i])) return actuales[i];
    cambio = true;
    return nombre;
  });
  if (!cambio) return;
  encabezado.setValues([nuevos]).setFontWeight('bold').setBackground('#F2EAD8');
  var formato = clave === 'ventas' ? { 'M2:M': FORMATO_DINERO }
    : clave === 'productos' ? { 'L2:L': FORMATO_FECHA }
    : { 'P2:T': FORMATO_DINERO };
  Object.keys(formato).forEach(function (a1) { h.getRange(a1).setNumberFormat(formato[a1]); });
}

function asegurarPestanasDeApartados() {
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var creada = false;
  ['apartados', 'abonos'].forEach(function (clave) {
    var t = TABLAS[clave];
    if (libro.getSheetByName(t.nombre)) return;
    var h = libro.insertSheet(t.nombre);
    h.getRange(1, 1, 1, t.columnas.length).setValues([t.columnas]).setFontWeight('bold').setBackground('#F2EAD8');
    h.setFrozenRows(1);
    creada = true;
  });
  if (!creada) return;
  darFormatoDeApartados();
  protegerApartados();
}

/** Abonos: advertencia en toda la pestaña. Apartados: A:Q; Producción y Notas quedan libres para la dueña. */
function protegerApartados() {
  var abonos = hoja('abonos');
  if (!abonos.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) {
    abonos.protect()
      .setDescription('La llena la tablet. Corregir aquí descuadra la hoja.')
      .setWarningOnly(true);
  }
  var apartados = hoja('apartados');
  if (!apartados.getProtections(SpreadsheetApp.ProtectionType.RANGE).length) {
    apartados.getRange(1, 1, apartados.getMaxRows(), COLUMNA_APARTADO_SUBIDO + 1).protect()
      .setDescription('La llena la tablet. Solo Producción y Notas se escriben aquí.')
      .setWarningOnly(true);
  }
}

function darFormatoDeApartados() {
  var formatos = {
    apartados: { 'C2:C': FORMATO_FECHA, 'I2:K': FORMATO_DINERO, 'L2:L': FORMATO_FECHA, 'N2:N': FORMATO_FECHA,
      'Q2:Q': FORMATO_FECHA },
    abonos: { 'D2:D': FORMATO_FECHA, 'G2:G': FORMATO_DINERO, 'I2:I': FORMATO_FECHA },
  };
  Object.keys(formatos).forEach(function (clave) {
    var h = hoja(clave);
    Object.keys(formatos[clave]).forEach(function (a1) { h.getRange(a1).setNumberFormat(formatos[clave][a1]); });
  });
  var h = hoja('apartados');
  h.getRange(1, COLUMNA_PRODUCCION + 1).setNote(
    'Producción: la escribes tú. «En producción» o «Listo». La tablet lo muestra en el mostrador.',
  );
  h.getRange(1, COLUMNA_NOTAS + 1).setNote('Notas internas: no salen de la hoja.');
  h.getRange(1, 8).setNote('Teléfono del cliente: solo vive en esta pestaña. No sale en tickets ni en el reporte por correo.');
  h.getRange(2, COLUMNA_PRODUCCION + 1, Math.max(1, h.getMaxRows() - 1), 1).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList([PRODUCCION.enProduccion, PRODUCCION.listo], true)
      .setAllowInvalid(false)
      .build(),
  );
}

/** Texto del folio de un apartado: A-0007. */
function folioDeApartado(folio) {
  var t = String(folio);
  while (t.length < 4) t = '0' + t;
  return 'A-' + t;
}

function problemaDeApartado(a) {
  if (!a || typeof a !== 'object' || !esId(a.id)) return 'apartado sin ID';
  if (!esEntero(a.folio) || a.folio < 1) return 'folio inválido';
  if (!esFecha(a.creadoEn)) return 'fecha inválida';
  if (!esId(a.cajaId)) return 'apartado sin caja';
  if (!texto(a.titulo)) return 'apartado sin título';
  if (!texto(a.cliente)) return 'apartado sin cliente';
  if (a.precioAcordado !== undefined && a.precioAcordado !== null && (!esEntero(a.precioAcordado) || a.precioAcordado <= 0)) {
    return 'precio acordado inválido';
  }
  if (!esFecha(a.fechaEntrega)) return 'fecha de entrega inválida';
  if (!ESTADO_APARTADO[a.estado]) return 'estado inválido';
  if (a.estado === 'entregado' && (!esId(a.ventaId) || !esFecha(a.entregadoEn))) return 'entrega sin venta o sin fecha';
  if (a.estado === 'cancelado' && !texto(a.motivoCancelacion)) return 'cancelación sin motivo';
  return '';
}

/**
 * Guarda los apartados que sube la tablet: uno nuevo se agrega; uno que ya
 * está se actualiza (su estado, fecha de entrega, precio…). Producción y
 * Notas son de la dueña y nunca se tocan. Regresa también los ID tocados para
 * recalcular Anticipos y Saldo.
 */
function registrarApartados(apartados, ahora) {
  var r = { aceptados: [], rechazados: [], tocados: [] };
  if (!apartados.length) return r;
  var t = leerTabla('apartados');
  var porId = indicePorId(t);
  var ventasPorId = {};
  var tv = leerTabla('ventas');
  tv.filas.forEach(function (f) {
    var id = texto(f[0]);
    if (id) ventasPorId[id] = f[1];
  });
  var nuevas = [];

  apartados.forEach(function (a) {
    var motivo = problemaDeApartado(a);
    if (!motivo && a.estado === 'entregado' && ventasPorId[a.ventaId] === undefined) {
      motivo = 'la venta de la entrega todavía no llega a la hoja';
    }
    if (motivo) return r.rechazados.push({ tipo: 'apartado', id: idSeguro(a), motivo: motivo });
    r.aceptados.push(a.id);
    r.tocados.push(a.id);

    var fila = [celda(a.id), folioDeApartado(a.folio), new Date(a.creadoEn), celda(a.cajaId), celda(a.titulo),
      celda(a.descripcion), celda(a.cliente), celda(a.telefono),
      a.precioAcordado ? pesos(a.precioAcordado) : '', '', '', new Date(a.fechaEntrega),
      ESTADO_APARTADO[a.estado], esFecha(a.entregadoEn) ? new Date(a.entregadoEn) : '',
      esId(a.ventaId) && ventasPorId[a.ventaId] !== undefined ? ventasPorId[a.ventaId] : '', a.estado === 'cancelado' ? celda(a.motivoCancelacion) : '', ahora];

    if (Object.prototype.hasOwnProperty.call(porId, a.id)) {
      var fn = porId[a.id] + 2;
      // Anticipos y Saldo (J:K) se recalculan después; aquí se conservan.
      var actual = t.filas[porId[a.id]];
      fila[9] = actual[9];
      fila[10] = actual[10];
      t.hoja.getRange(fn, 1, 1, COLUMNA_APARTADO_SUBIDO + 1).setValues([fila]);
    } else {
      porId[a.id] = t.filas.length + nuevas.length;
      nuevas.push(fila.concat(['', '']));
    }
  });
  escribirFilas(t.hoja, nuevas);
  return r;
}

function registrarAbonos(abonos, ahora) {
  var r = { aceptados: [], rechazados: [], tocados: [] };
  if (!abonos.length) return r;
  var yaEstan = idsDe('abonos', 0);
  var apartados = leerTabla('apartados');
  var folios = {};
  apartados.filas.forEach(function (f) {
    var id = texto(f[0]);
    if (id) folios[id] = texto(f[1]);
  });
  var filas = [];

  abonos.forEach(function (b) {
    var motivo = !b || typeof b !== 'object' || !esId(b.id) ? 'abono sin ID'
      : !esId(b.apartadoId) ? 'abono sin apartado'
        : !esId(b.cajaId) ? 'abono sin caja'
          : !esFecha(b.creadoEn) ? 'fecha inválida'
            : !FORMAS_PAGO[b.forma] || b.forma === 'anticipo' ? 'forma de pago inválida'
              : !esEntero(b.monto) || b.monto <= 0 ? 'monto inválido'
                : folios[b.apartadoId] === undefined ? 'el apartado todavía no llega a la hoja' : '';
    if (motivo) return r.rechazados.push({ tipo: 'abono', id: idSeguro(b), motivo: motivo });
    r.aceptados.push(b.id);
    r.tocados.push(b.apartadoId);
    if (yaEstan[b.id]) return;
    yaEstan[b.id] = true;
    filas.push([celda(b.id), celda(b.apartadoId), folios[b.apartadoId], new Date(b.creadoEn), celda(b.cajaId),
      FORMAS_PAGO[b.forma], pesos(b.monto), celda(b.referencia), ahora]);
  });
  escribirFilas(hoja('abonos'), filas);
  return r;
}

/** Anticipos (suma de abonos) y Saldo (precio acordado − anticipos) de los apartados que cambiaron. */
function recalcularApartados(ids) {
  if (!ids.length) return;
  var t = leerTabla('apartados');
  var porId = indicePorId(t);
  var sumas = {};
  leerTabla('abonos').filas.forEach(function (f) {
    var id = texto(f[1]);
    if (id) sumas[id] = (sumas[id] || 0) + centavosDe(f[6]);
  });
  var vistos = {};
  ids.forEach(function (id) {
    if (vistos[id] || !Object.prototype.hasOwnProperty.call(porId, id)) return;
    vistos[id] = true;
    var fila = t.filas[porId[id]];
    var anticipos = sumas[id] || 0;
    var precio = fila[8] === '' ? null : centavosDe(fila[8]);
    t.hoja.getRange(porId[id] + 2, 10, 1, 2).setValues([[pesos(anticipos), precio === null ? '' : pesos(precio - anticipos)]]);
  });
}

/**
 * Lo que la dueña marcó en «Producción» de los apartados abiertos, para que
 * la tablet lo muestre: { <id>: 'en-produccion' | 'listo' | '' }.
 */
function produccionDeApartados() {
  var r = {};
  leerTabla('apartados').filas.forEach(function (f) {
    var id = texto(f[0]);
    if (!id || texto(f[12]) !== ESTADO_APARTADO.abierto) return;
    var valor = normalizar(f[COLUMNA_PRODUCCION]);
    r[id] = valor === 'listo' ? 'listo' : valor.indexOf('produccion') !== -1 ? 'en-produccion' : '';
  });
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
  asegurarColumnasNuevas();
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
    // Apartados (vacío en cortes de antes de los apartados).
    anticiposEfectivo: centavosDe(fila[COLUMNA_ANTICIPOS]),
    anticiposTarjeta: centavosDe(fila[COLUMNA_ANTICIPOS + 1]),
    anticiposTransferencia: centavosDe(fila[COLUMNA_ANTICIPOS + 2]),
    anticipoAplicado: centavosDe(fila[COLUMNA_ANTICIPOS + 3]),
    anticiposRetenidos: centavosDe(fila[COLUMNA_ANTICIPOS + 4]),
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
  var r = [
    ['Fondo inicial', dinero(c.fondo)],
    ['+ Ventas en efectivo', dinero(c.efectivo)],
  ];
  if (c.anticiposEfectivo > 0) r.push(['+ Anticipos en efectivo', dinero(c.anticiposEfectivo)]);
  return r.concat([
    ['− Gastos', dinero(c.gastos)],
    ['Efectivo esperado', dinero(c.esperado), true],
    ['Efectivo contado', dinero(c.contado)],
    ['Diferencia', textoDiferencia(c.diferencia), true],
  ]);
}

/** Anticipo aplicado a ventas y apartados del día: renglones extra, solo si hubo. */
function renglonesDeApartados(c) {
  var recibidos = c.anticiposEfectivo + c.anticiposTarjeta + c.anticiposTransferencia;
  var r = [];
  if (recibidos > 0) {
    r.push(['Anticipos recibidos hoy', dinero(recibidos)]);
    r.push(['  Efectivo', dinero(c.anticiposEfectivo)]);
    r.push(['  Tarjeta', dinero(c.anticiposTarjeta)]);
    r.push(['  Transferencia', dinero(c.anticiposTransferencia)]);
  }
  if (c.anticiposRetenidos > 0) r.push(['Anticipos retenidos (apartados cancelados)', dinero(c.anticiposRetenidos)]);
  return r;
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
  if (c.anticipoAplicado > 0) l.push('Anticipo aplicado (de apartados): ' + dinero(c.anticipoAplicado));
  var apartadosTexto = renglonesDeApartados(c);
  if (apartadosTexto.length) {
    l.push('', 'APARTADOS');
    apartadosTexto.forEach(function (r) { l.push(r[0] + ': ' + r[1]); });
  }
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

  var renglonesVentas = [
    [e(cuantos(c.ventas, 'venta', 'ventas')), ''],
    ['Efectivo', e(dinero(c.efectivo))],
    ['Tarjeta', e(dinero(c.tarjeta))],
    ['Transferencia', e(dinero(c.transferencia))],
  ];
  if (c.anticipoAplicado > 0) renglonesVentas.push(['Anticipo aplicado (de apartados)', e(dinero(c.anticipoAplicado))]);
  renglonesVentas.push(['Total vendido', e(dinero(c.total)), true]);
  h.push(seccion('Ventas', tabla(renglonesVentas)));
  var apartadosHtml = renglonesDeApartados(c);
  if (apartadosHtml.length) {
    h.push(seccion('Apartados', tabla(apartadosHtml.map(function (r) {
      return [e(r[0].replace(/^ +/, '· ')), e(r[1])];
    }))));
  }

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
