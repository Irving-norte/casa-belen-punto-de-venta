# Hoja de inventario (Google Sheets + Apps Script)

El script de esta carpeta vive dentro de la hoja de Google de la tienda. Hace
dos cosas:

- **Menú «Casa Belén»** en la hoja: preparar la hoja, registrar entradas y
  conteos, revisar productos y vincular la tablet.
- **Aplicación web** que llama la tablet: recibe ventas, pagos, gastos y
  cortes, y le regresa los productos, precios y existencias.
- **Reporte del corte por correo** a la cuenta dueña de la hoja, en cuanto
  llegan el corte y todas sus ventas.
- **Apartados** (pedidos con anticipo): la tablet sube cada apartado, sus
  abonos y la venta de la entrega (ver «Apartados»).

| Archivo | Qué es |
|---|---|
| `Codigo.gs` | Todo el script. |
| `CatalogoInicial.gs` | Los productos con los que arranca una hoja nueva. **Generado** con `npm run catalogo:hoja` desde `src/data/catalogo.ts`. |
| `appsscript.json` | Manifiesto (zona horaria y permisos de la aplicación web). Opcional. |

> **Dos hojas, nunca mezcladas.** La hoja real de la tienda y una hoja de
> pruebas aparte para QA. Al preparar cada una se le dice cuál es; la tablet de
> la tienda (app de producción) no puede sincronizar con la de pruebas, ni la
> app de QA con la real.

---

## Instalar (una vez por hoja)

1. **Crear la hoja.** En Google Sheets, con la cuenta de la tienda, crea una
   hoja nueva. Nombre sugerido: «Casa Belén · Inventario» (la de pruebas:
   «Casa Belén · Inventario QA»).
2. **Pegar el script.** En la hoja: **Extensiones → Apps Script**.
   - Borra lo que trae `Código.gs` y pega el contenido de `Codigo.gs`.
   - Agrega un archivo (**+ → Secuencia de comandos**) llamado `CatalogoInicial`
     y pega `CatalogoInicial.gs`.
   - Guarda (ícono de disco).
3. **Preparar la hoja.** Recarga la hoja. Aparece el menú **Casa Belén**.
   **Casa Belén → Preparar hoja**.
   - Google pide autorizar: elige la cuenta → «Configuración avanzada» → «Ir a
     … (no seguro)» → Permitir. Es tu propio script; Google avisa porque no lo
     revisó. Google deja elegir permisos con casillas: **marca todos**. Uno
     es **enviar correo como tú**: es para el reporte del corte, que solo se
     manda a la cuenta dueña de la hoja.
   - Pregunta si es la hoja de PRUEBAS: **No** para la hoja real, **Sí** para
     la de QA. No se puede cambiar después.
   - Crea las pestañas y carga los 231 productos, sus existencias en 0 y la bodega (ver «Bodega y traspasos»).
4. **Publicar la aplicación web.** En Apps Script: **Implementar → Nueva
   implementación → ⚙ → Aplicación web**.
   - Ejecutar como: **Yo**.
   - Quién tiene acceso: **Cualquier usuario**. La tablet no inicia sesión en
     Google. Lo que protege la hoja es la clave de la tablet.
   - **Implementar** y copia la URL que termina en `/exec`.
5. **Vincular la tablet.** En la hoja: **Casa Belén → Vincular tablet**. La
   primera vez te pide la URL `/exec` del paso 4: pégala. Copia el enlace,
   mándatelo (por ejemplo, por WhatsApp) y ábrelo **en Chrome de la tablet** →
   **Vincular esta tablet**. La tablet sube lo pendiente y descarga productos y
   existencias. Para la hoja de pruebas, ábrelo en una computadora o teléfono,
   nunca en la tablet de la tienda.

   Si la tablet dice «No se pudo conectar con la hoja» y sí hay internet:
   abre la URL `/exec` en una ventana de incógnito (debe mostrar
   `{"ok":true,…}`; si pide iniciar sesión, el acceso no es «Cualquier
   usuario»), revisa con **Casa Belén → Cambiar dirección del script** que la
   URL guardada sea la tuya y genera un enlace nuevo.
6. **Inventario inicial.** En la pestaña **Existencias**, escribe en la
   columna **Conteo** lo que hay de cada cosa (piezas; kilos para las ceras,
   con punto decimal: `12.5`) y usa **Casa Belén → Registrar entradas,
   conteos y traspasos**. Lo que no se cuenta no
   muestra existencia en la tablet.

## Uso diario

| Para… | En la hoja |
|---|---|
| Registrar mercancía que llegó | Existencias → columna **Entrada** → Casa Belén → Registrar entradas, conteos y traspasos (o la **casilla ☐**, desde el celular: ver «Casilla de registro») |
| Corregir con un conteo físico | Existencias → columna **Conteo** → Casa Belén → Registrar entradas, conteos y traspasos (registra la diferencia como ajuste). Antes de registrar, la hoja dice cuándo sincronizó la tablet por última vez. |
| Cambiar un precio o un nombre | Productos → edita la celda. La tablet lo recibe en su siguiente sincronización (o con «Sincronizar ahora»). |
| Agregar un producto | Productos → renglón nuevo con Categoría, Nombre y precio; deja el **ID vacío** (lo pone el script). |
| Agregar o editar un producto, o contar/ajustar existencias de la tienda **desde la tablet** | Catálogo (pestaña de arriba de la app), con internet. La columna **Actualizado** de Productos la llena sola el script (también al editar a mano) para avisar si el producto cambió en la hoja mientras se editaba. **Artículo** y **Descuenta** se siguen llenando solo en la hoja. |
| Dejar de vender algo | Productos → **Activo = No**. No borres renglones: las ventas pasadas los usan. |
| Ver si algo tiene errores | Casa Belén → Revisar productos |
| Ver qué falta reabastecer | Existencias → columna **Mínimo**; «Estado» dice «Reabastecer» al llegar a ese número |
| Volver a mandar el reporte por correo | En la tablet: «Último corte» → **Reenviar**. En la hoja: **Casa Belén → Enviar reporte del último corte** |

**Regla de conteo.** Un conteo compara lo que contaste contra lo que dice la
hoja en ese momento. Si la tablet tiene una venta sin subir, esa venta se
descontaría dos veces (en el ajuste y al subir). Por eso: cuenta con la
tablet en **«Hoja al día»** y no vendas entre que cuentas y le das
*Registrar*. Lo más fácil es contar al cerrar, después del corte. Si algo
queda mal, vuelve a contar ese producto: el conteo deja la existencia en lo
que contaste. Las entradas solo suman: se registran a cualquier hora.

Las columnas **Existencia** y **Estado** son fórmulas (la suma de
Movimientos): no escribas en ellas. Si alguien escribe encima o aparece
`#ERROR!`, el script vuelve a poner las fórmulas en la siguiente
sincronización de la tablet (o al usar Registrar entradas, conteos y traspasos). Lo que
ve la tablet siempre sale de Movimientos, no de esa columna.

Reglas de la pestaña Productos:

- **Precio General** y **Precio Alumno**: si Alumno está vacío o es igual,
  el precio es el mismo para los dos.
- **Productos variables** (cirios, portavelas…): llena **Precio mínimo** y
  **Precio máximo** y deja vacíos los otros dos; el vendedor captura el precio.
- **Variantes**: colores separados por coma («Amarillo, Azul, Rojo»). Cada
  color lleva su propia existencia.
- **Artículo** y **Descuenta**: solo para lo que sale de un mismo costal. Ej.:
  «Soya APF 1 kg» y «Soya APF ½ kg» tienen Artículo «Soya APF» y descuentan
  «1 kg» y «0.5 kg». Vacío = el producto lleva su propia existencia por pieza.
  En las ceras, **Descuenta** se escribe con su unidad («1 kg», «½ kg»,
  «250 g») o en gramos sin unidad (`1000`, `500`); la hoja lo convierte a la
  **Unidad** de su renglón en Existencias. Un número chico sin unidad (`0.5`)
  marca error para que no se confunda con gramos.

Unidad de las ceras (pestaña Existencias, columna **Unidad**): `kg` (así
vienen) o `g`. Se puede cambiar a mano en cualquier momento: en la siguiente
sincronización (o al registrar entradas, conteos y traspasos) la hoja convierte lo que
ya había con un ajuste («Cambio de unidad: 25,000 g = 25 kg»), su
**Mínimo** y lo que descuenta cada presentación. Entrada, Conteo y Mínimo van
en la unidad que diga el renglón.

Pabilo en carrete (Pabilo #8 a #32, Mecha de algodón, Pabilo con alma de
plomo): se vende por metro y su existencia va en metros (Unidad `m`). Al
llegar un carrete, en **Entrada** van sus metros.

## Bodega y traspasos

La bodega es aparte de la tienda y la tablet no la ve: cuatro pestañas que
«Preparar hoja» agrega sin tocar lo que ya hay.

| Pestaña | Para qué |
|---|---|
| **Bodega** | Cuánto hay de cada material, en la unidad en que se cuenta (`g`, `kg`, `ml`, `l`, `pieza` o `m`). Columnas **Entrada**, **Conteo** y **Mínimo** como en Existencias. |
| **Traspasos** | Lo que pasa de la bodega a la tienda: una línea por traspaso. |
| **Equivalencias** | Cuánto material de bodega lleva cada pieza que se vende («Aromas 30 ml» = `30 ml`). |
| **Movimientos bodega** | Lo que mueve la bodega (la llena el menú; protegida con advertencia). |

- **Entrada y Conteo de bodega**: igual que en la tienda. Pueden llevar unidad
  («1 l», «250 ml», «½ kg»): se convierte a la Unidad del renglón. Un conteo de
  bodega solo ajusta la bodega; un conteo de tienda nunca toca la bodega.
- **Traspaso**: en **Traspasos** escribe el **Producto** (o el artículo, p. ej.
  «Soya APF»), la **Variante** si tiene (el color) y la **Cantidad** en la
  unidad de la **tienda** (piezas; kg las ceras; metros el pabilo). La
  **Categoría** solo si el nombre se repite («Lavanda» está en Aromas 30 ml y en
  Aromas ¼ L). Luego **Casa Belén → Registrar entradas, conteos y traspasos**:
  resta de la bodega lo que gastan esas piezas y las suma en la tienda, en un
  solo paso. **Estado** dice «Registrado» (no se vuelve a registrar) o «No se
  registró: …» con lo que falta, y se reintenta.
- **Equivalencias**: columnas **Categoría**, **Producto**, **Artículo de
  bodega** y **Cantidad por pieza**. Un renglón con Producto aplica a ese
  producto; con solo Categoría, a todos los de la categoría (así las ~100
  aromas son 4 renglones). El Artículo de bodega puede llevar `{producto}` y
  `{variante}` («Aroma {producto}», «Pigmento líquido {variante}»); vacío = el
  nombre del producto. **Cantidad por pieza** siempre lleva unidad («30 ml»,
  «3 g», «25 g»).
- **Sin renglón de equivalencia**: las ceras (la tienda las cuenta en kg o g) se
  pasan igual de la bodega, con el mismo nombre. Cualquier otro producto sin
  equivalencia **no se registra**: avisa, no adivina.
- **Peso con peso, volumen con volumen**: no se convierten litros a kilos.
- **Bodega en negativo**: el traspaso se registra, pero la bodega queda en
  **«Falta registrar»** y el aviso del menú lo nombra: falta una entrada o un
  conteo.
- **Cambiar la Unidad** de un material de bodega (g ↔ kg, ml ↔ l) convierte lo
  que había y su Mínimo una sola vez, como en la tienda.
- La hoja nueva trae las equivalencias descritas por Irving (aromas, olimpia,
  estearina, ácido esteárico, protector UV, pigmentos, micas, pabilo y ficha
  botón). Las que no se conocen quedan **vacías** (la cantidad de Protector UV,
  cuánto pesa un metro de cada pabilo, cuánto una bolsa de ficha botón): el
  traspaso avisa «falta la Cantidad por pieza» hasta que se escriban.

Las pestañas **Movimientos, Movimientos bodega, Ventas, Detalle de ventas,
Pagos, Gastos y Cortes** las llena la tablet o el menú: están protegidas con advertencia porque
corregirlas a mano descuadra las existencias y el corte.

## Reporte del corte por correo

Cuando la tablet sube un corte, la hoja espera a tener **todas sus ventas**
(si la tablet tenía muchas pendientes, pueden llegar en varias vueltas) y
manda el reporte a la **cuenta dueña de la hoja**, desde esa misma cuenta.

- **Asunto:** «Corte 27 nov – 1 dic · $1,292 · Diferencia $0» (la hoja de
  pruebas agrega «[PRUEBAS]»).
- **Al inicio, las alertas:** faltante o sobrante en el corte, precios
  capturados fuera de rango y productos por reabastecer (los que tienen
  **Mínimo** y ya llegaron a él).
- **Después:** ventas y total por forma de pago, los 10 productos más
  vendidos, gastos, el corte con su diferencia, lo que hay que reabastecer y
  un botón para abrir la hoja.

La pestaña **Cortes** dice en «Reporte enviado» cuándo salió; «Pendiente» si
faltan ventas por llegar, o «No se envió: …» si el correo falló (no reintenta
solo: se manda desde la tablet con **Enviar reporte**). Los cortes de antes de
esta versión no se mandan solos. Google permite unos 100 correos al día con
una cuenta normal de Gmail; el reporte usa uno por corte.
## Casilla de registro (desde el celular o la tablet)

Los menús de Apps Script **no aparecen en la app de Google Sheets del celular**.
Para registrar sin la PC, Existencias, Bodega y Traspasos tienen una **casilla
☐ en el encabezado** (la celda justo después de la última columna; el
encabezado está congelado, así que siempre se ve). A su lado dice qué se
registró en la última vez; tocando esa celda se lee completa.

1. **Una sola vez, desde la PC:** Casa Belén → **Activar casilla de registro**.
   Crea el disparador de edición y Google pide un permiso nuevo (marca todos).
   Si la hoja se copia, el disparador no se copia: hay que activarla otra vez.
2. Escribe Entrada, Conteo o Traspasos (en la hoja del celular) y **marca la
   casilla**: hace lo mismo que Casa Belén → Registrar entradas, conteos y
   traspasos, en el mismo orden (bodega, traspasos, tienda). La casilla se
   desmarca sola; lo registrado se limpia; lo que no se pudo registrar se queda
   en la hoja y el resultado dice qué corregir (los primeros 3; el menú de la PC
   los muestra todos).
3. **Con conteos de tienda** la primera marca **solo avisa** (cuándo sincronizó
   la tablet por última vez) y no registra nada; la segunda marca, dentro de 10
   minutos, sí registra. Es la misma confirmación que pide el menú: una venta
   de la tablet que aún no sube se descontaría dos veces.
4. Un doble toque no registra dos veces. Si el celular no dispara el
   disparador, el menú de la PC sigue haciendo lo mismo.

## Apartados (pedidos con anticipo)

Dos pestañas nuevas, que aparecen solas la primera vez que se sincroniza con
el script nuevo (o con Casa Belén → Preparar hoja):

- **Apartados**: un renglón por pedido. La tablet escribe de **ID** a
  **Subido** (folio `A-0001`, título, cliente, **teléfono**, precio acordado,
  anticipos, saldo, fecha de entrega, estado Abierto / Entregado / Cancelado,
  venta de la entrega y motivo de cancelación). **Tú escribes solo dos
  columnas**: **Producción** («En producción» o «Listo», con lista) y
  **Notas** (internas). La tablet nunca las pisa, y la producción se muestra en
  el mostrador. El resto está protegido con advertencia.
- **Abonos de apartados**: cada anticipo o abono con su forma de pago. Se llena
  sola.

Además, **Ventas** gana la columna *Anticipo aplicado*, **Pagos** puede decir
«Anticipo» y **Cortes** gana *Anticipos efectivo / tarjeta / transferencia*,
*Anticipo aplicado* y *Anticipos retenidos*. En hojas que ya estaban en uso
las columnas se agregan solas, sin tocar nada de lo que hay.

- El anticipo es dinero que entró a la caja el día que se recibió, **pero no es
  venta todavía**: la venta se registra al entregar, con el anticipo aplicado.
  El reporte por correo agrega los renglones de anticipos solo si los hubo.
- La línea «Pedido A-0007: …» de la venta de una entrega **no mueve
  existencias** de la tienda.
- El **teléfono del cliente** solo vive en la pestaña Apartados: no sale en
  Ventas, Pagos, el ticket ni el correo.
- **Catálogo desde la app (protocolo 3):** acciones `catalogo`, `producto`,
  `inventario` y `existencias` (solo con protocolo ≥ 3; la app de antes no las
  usa). Productos gana la columna **Actualizado** (L), que el script crea sola
  al sincronizar. El disparador simple `onEdit` la sella al editar Productos a
  mano. Las entradas y conteos de la app se registran en Movimientos con
  Referencia «Tablet» y son idempotentes (el ID de la operación es el ID del
  movimiento).
- **Compatibilidad:** el script entiende el protocolo 1 (la app de antes), el
  2 (con apartados) y el 3 (catálogo) y contesta con la versión que recibe. Se puede publicar
  **antes** de actualizar la app, y mientras tanto la tablet sigue como estaba.

## Actualizar el script

Cuando cambie `Codigo.gs` en el repo:

1. Pega la versión nueva en Apps Script y guarda.
2. **Si la versión nueva pide un permiso nuevo** (por ejemplo, enviar correo
   para el reporte del corte), recarga la hoja y usa una vez **Casa Belén →
   Enviar reporte del último corte**: Google pide autorizar y deja elegir
   permisos con casillas: **marca todos**. Sin el permiso de correo todo lo
   demás sigue funcionando, pero el reporte no sale y la tablet dice «falta
   autorizar el envío de correo». Si el menú no vuelve a preguntar: en
   **Extensiones → Apps Script**, elige arriba la función
   `autorizarPermisos`, **Ejecutar → Revisar permisos** y marca todos.
3. **Implementar → Administrar implementaciones → ✏️ (editar) → Versión:
   Nueva versión → Implementar.** Así la URL `/exec` no cambia y la tablet
   sigue vinculada. Una *Nueva implementación* crearía otra URL y habría que
   volver a vincular. Si en la lista hay varias implementaciones, edita la
   que tiene la misma URL que muestra **Casa Belén → Cambiar dirección del
   script** (la que usa la tablet; toca Cancelar para no cambiarla).
4. **Comprueba** abriendo esa URL `/exec` en el navegador: debe decir
   `"script":"…"` con la versión que pegaste (la de `REVISION_SCRIPT` al
   inicio de `Codigo.gs`). Si dice otra o no aparece, la tablet sigue usando
   la versión anterior: repite el paso 3.

`CatalogoInicial.gs` solo se usa al preparar una hoja con Productos vacía; en
una hoja que ya está en uso no hace falta actualizarlo.

## Seguridad

- La **clave de la tablet** se guarda en las propiedades del script, no en
  una celda: quien tenga acceso a la hoja compartida no la ve. Va dentro del
  enlace de vinculación: no lo compartas. Si se filtra: **Casa Belén → Cambiar
  clave de la tablet** y vuelve a vincular.
- El texto que manda la tablet se guarda siempre como texto (nunca como
  fórmula).
- El **teléfono del cliente** del ticket no sale de la tablet. El de un
  apartado sí sube, pero solo a la pestaña Apartados.
- Con una cuenta de Google Workspace, el administrador puede impedir el acceso
  «Cualquier usuario»; con una cuenta normal de Gmail funciona.

## Pruebas

El repo [casa-belen-punto-de-venta-qa](https://github.com/Irving-norte/casa-belen-punto-de-venta-qa)
corre este mismo script sobre una hoja simulada (sin Google): módulos
`tests/hoja` (el script solo, con la bodega y la casilla) y `tests/sincronizacion` (la app y el script
juntos) y `tests/reporte` (el reporte por correo visto desde la tablet), con
un correo simulado: ninguna prueba manda correos. La instalación real en una
hoja de pruebas de Google es el caso manual MA-02, y el correo real, MA-03.
