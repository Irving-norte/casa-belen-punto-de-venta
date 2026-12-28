# Casa Belén — Punto de venta

Punto de venta de la tienda física de Cerería Casa Belén, para usarse en una
tablet. Es una PWA (app web instalable) que funciona sin internet: todo se
guarda primero en la tablet (IndexedDB) y se sincroniza con la hoja de
inventario de Google cuando hay conexión.

**App en vivo:** https://irving-norte.github.io/casa-belen-punto-de-venta/

Pruebas end-to-end (Playwright): [casa-belen-punto-de-venta-qa](https://github.com/Irving-norte/casa-belen-punto-de-venta-qa)

---

## Qué hace

### Fase 1 — la caja

- **Apertura de caja** con fondo inicial en efectivo. Sin caja abierta no se vende.
- **Venta**: catálogo por categoría y buscador, tarifa General / Alumno,
  pigmentos por color y productos variables con precio capturado.
- **Productos variables** (cirios, portavelas, copaleros, cera escamada):
  el vendedor escribe el precio; fuera del rango mínimo–máximo la app pide
  confirmar, pero no bloquea.
- **Cobro** en efectivo, tarjeta, transferencia o mixto. El efectivo
  calcula el cambio; tarjeta y transferencia solo se registran.
- **Ticket impreso** en una impresora térmica Bluetooth de 80 mm (ver
  [Impresora de tickets](#impresora-de-tickets)). Ya no se usa WhatsApp.
- **Gastos del día** (bolsas, cajas…) que salen del efectivo.
- **Corte de caja**: efectivo esperado = fondo + ventas en efectivo − gastos,
  contra el efectivo contado.

### Fase 2 — la hoja de inventario

- **Hoja de Google + Apps Script** (`apps-script/`, ver su
  [README](apps-script/README.md) para instalarla): Productos, Categorías,
  Existencias, Movimientos, Ventas, Detalle de ventas, Pagos, Gastos y Cortes.
- **Sincronización automática**: al abrir la app, al volver el internet,
  segundos después de cada venta, gasto o corte, y cada 3 minutos. También con
  «Sincronizar ahora». Cada registro lleva un ID: reenviar nunca duplica.
- **Productos y precios desde la hoja**: la tablet los descarga; cambiar un
  precio ya no requiere publicar la app. `src/data/catalogo.ts` queda como
  catálogo de arranque (antes de la primera descarga).
- **Existencias** por movimientos (ventas, entradas y conteos). La tablet
  muestra «Quedan 3» / «Quedan 1.5 kg» y avisa «Sin existencias», pero nunca
  bloquea una venta. Las ceras se llevan en kilos y sus presentaciones (1 kg y
  ½ kg) descuentan del mismo costal; el pabilo en carrete se vende y se cuenta
  por metro. Lo que nunca se ha contado no muestra existencia.
- **Catálogo desde la tablet**: crear y editar productos, y en Existencias
  registrar entradas, conteos y mínimos (con «Contar ahora» para los renglones
  sin contar). Para guardar hace falta internet.
- **Catálogo sin esperas**: se pinta con la última lectura guardada en la
  tablet («Actualizado hace X min») y solo vuelve a pedirla a la hoja al entrar
  si tiene más de 3 minutos, al volver el internet o con **Actualizar**. Sin
  internet se puede ver.
- **Existencias en segundo plano**: al guardar, el panel se cierra, el renglón
  dice «Guardando…» y el envío sigue aunque se salga de Catálogo o se reinicie
  la app. Lo que la hoja rechaza queda arriba de la lista, con un punto rojo en
  la pestaña Catálogo, para reintentar, volver a contar o descartar. Crear y
  editar productos sí esperan la respuesta de la hoja.
- **Bodega** (solo en la hoja, la tablet no la ve): pestañas Bodega, Traspasos
  y Equivalencias. Un traspaso resta de la bodega y suma en la tienda en un
  solo paso, con la equivalencia de cada pieza (30 ml, 3 g, 25 g…). Detalle en
  `apps-script/README.md`.
- **Casilla de registro** en la hoja (Existencias, Bodega y Traspasos): registra
  entradas, conteos y traspasos desde el celular, donde el menú no aparece.
  Se activa una vez desde la PC (Casa Belén → Activar casilla de registro).
- **Apartados** (pedidos con anticipo): pantalla «Apartados» con alta en tres
  pasos (pedido, cliente, anticipo y fecha de entrega), abonos, entrega que
  cobra el saldo con el anticipo ya aplicado (pago «Anticipo»), cancelación
  (el anticipo se queda en el negocio) y comprobante impreso. El corte suma los
  anticipos recibidos (los de efectivo entran a la caja), el anticipo aplicado
  a lo entregado y los anticipos retenidos. Suben a las pestañas «Apartados» y
  «Abonos de apartados» (protocolo 2); lo que la dueña marca en «Producción» se
  ve en la tablet. El teléfono del cliente es opcional y solo se guarda en esa
  pestaña. Detalle de la hoja en `apps-script/README.md`.
- **Campana de entregas** en el encabezado (con la caja abierta, en todas las
  pantallas): el número son los apartados abiertos con entrega vencida, de hoy
  o de los próximos 7 días; al tocarla se despliega la lista (título y fecha de
  entrega, ordenada por fecha) y cada renglón abre el apartado. El número baja
  solo cuando el apartado se entrega o se cancela. Se calcula con los datos de
  la tablet (funciona sin internet) y se recalcula al cambiar de día. Solo lee:
  no toca abonos, ventas ni el corte.
- **Vinculación** con un enlace que genera la hoja (Casa Belén → Vincular
  tablet). La clave no está en el código: la app es pública.
- **Indicador** en el encabezado («Hoja al día», «2 por subir», «Sin
  internet…») que lleva a la pantalla de la hoja.
- **Reporte del corte por correo**: cuando el corte (y todas sus ventas)
  llega a la hoja, el script manda el reporte a la cuenta dueña de la hoja:
  alertas al inicio (diferencia en el corte, precios fuera de rango, productos
  por reabastecer), ventas y total por forma de pago, productos más vendidos,
  gastos, el corte y lo que hay que reabastecer, con un enlace a la hoja. En
  «Último corte» la tablet muestra «Reporte enviado hoy 3:52 p. m.» y permite
  **Reenviar** (con confirmación) o **Enviar reporte** si el correo falló. La
  hoja anota cuándo se mandó (Cortes → «Reporte enviado»).
- **Entornos separados**: la app de producción solo sincroniza con la hoja
  real y la de QA solo con la de pruebas (lo revisan la app y el script).
- **Privacidad**: la tablet no pide datos del cliente (salvo en un apartado, que guarda nombre y teléfono opcional solo en su pestaña). Lo del ticket (cuándo se
  imprimió) se queda en la tablet; el teléfono de ventas de cuando había
  WhatsApp nunca se sube.

## Stack

Vite + React + TypeScript + Tailwind CSS 4 + Dexie (IndexedDB) +
`vite-plugin-pwa`. Sin servidor: el sitio es 100% estático y se publica en
GitHub Pages.

```bash
npm install
npm run dev            # servidor local con recarga en vivo
npm run build          # typecheck + build de producción
npm run catalogo:hoja  # regenera apps-script/CatalogoInicial.gs desde src/data/catalogo.ts
```

Cada `git push` a `main` corre `.github/workflows/desplegar.yml`
(typecheck, build y publicación). En cada Pull Request, `ci.yml` corre el
typecheck, el build y revisa que `apps-script/CatalogoInicial.gs` esté al día.

## Impresora de tickets

Al terminar una venta, la pantalla del ticket tiene **Imprimir ticket**. El
ticket sale en papel de 80 mm con el diseño de la tienda: encabezado centrado,
productos en el orden de la venta (cantidad, nombre completo, precio por pieza
e importe), total grande, pagos con efectivo recibido y cambio, y pie de
gracias. La vista previa de la pantalla es exactamente lo que se imprime.

**Requisitos:** Google Chrome 138 o más nuevo en la tablet (Android). La app
debe instalarse desde Chrome: Samsung Internet no tiene Bluetooth clásico.

**Conectarla (una vez):**
1. Prender la impresora y emparejarla en **Ajustes › Bluetooth** de la tablet
   (si pide clave, suele ser 0000 o 1234).
2. En la app, el botón **Sin impresora** del encabezado (funciona sin abrir
   caja) o **Imprimir ticket** → **Buscar impresora**, y elegirla de la lista
   de Chrome. Se recuerda: no hay que volver a elegirla.
3. **Imprimir prueba** en el mismo panel (no es una venta). Si los acentos
   salen como símbolos, elegir «Sin acentos»; si la regla de números no cabe en
   un renglón, elegir «42 letras».

**Cómo funciona:** `src/lib/dominio/ticket.ts` arma los renglones (48 letras;
nombres largos pasan al renglón siguiente, importes a la derecha);
`src/lib/impresora/escpos.ts` los convierte a ESC/POS con la página de códigos
PC850 (acentos, ñ, ×, ½) y corta el papel; `src/lib/impresora/impresora.ts`
los manda:
- **Bluetooth clásico** (puerto serie SPP, casi todas las impresoras de
  tickets) con Web Serial. Chrome recuerda el permiso.
- **Bluetooth LE** con Web Bluetooth, para modelos que solo hablan BLE
  («¿No aparece? Buscar por Bluetooth LE»). Chrome para Android no recuerda
  este permiso: se elige otra vez al reabrir la app.

Imprimir no cambia la venta: solo anota en la tablet a qué hora se imprimió
(«Sin ticket» en Ventas del día si nunca se imprimió). Si la impresora no
responde, la app lo dice y se puede reintentar.

## Entorno de QA

La misma app se construye en modo QA desde el repo
[casa-belen-punto-de-venta-qa](https://github.com/Irving-norte/casa-belen-punto-de-venta-qa),
que la publica en https://irving-norte.github.io/casa-belen-punto-de-venta-qa/ y
corre las pruebas de Playwright contra ella.

```bash
VITE_ENTORNO=qa VITE_BASE=/casa-belen-punto-de-venta-qa/ npm run build
```

En QA la app muestra la franja «QA · datos de prueba» y usa su propia base de
datos (`casa-belen-pos-qa`) y sus propias claves de almacenamiento. Producción y
QA viven en el mismo dominio y el navegador separa los datos por dominio, así
que sin esto se mezclarían si un mismo navegador abre los dos. Regla: la tablet
de la tienda solo abre producción.

Los elementos que usan las pruebas llevan `data-testid`. Si cambias uno,
actualiza el localizador correspondiente en el repo de QA.

## Estructura

```
apps-script/         ← Script de la hoja de Google (se pega en la hoja).
scripts/             ← catalogo-hoja.ts (genera el catálogo inicial de la hoja).
src/
  data/catalogo.ts   ← Catálogo de arranque (precios en pesos, legibles).
  lib/
    dominio/         ← Reglas de negocio puras: precios, carrito, pagos,
                       corte, ticket, existencias, cola de capturas. Sin React
                       ni base de datos.
    db/              ← Base local (Dexie): cajas, ventas, gastos y lo que
                       se recibe de la hoja (hoja.repo.ts) y la cola de
                       existencias por mandar (cola.repo.ts).
    sincronizacion/  ← Formato de los mensajes con la hoja, llamada al
                       script, validación, el ciclo de sincronización y el
                       envío de la cola (enviarCola.ts).
    impresora/       ← Ticket impreso: letras PC850, comandos ESC/POS y
                       conexión Bluetooth (Web Serial y Web Bluetooth).
    hooks/           ← Conecta dominio y base con React (catálogo vigente,
                       existencias, sincronización, venta en curso, impresora).
  componentes/       ← Teclado numérico, modal, indicador de la hoja, panel de
                       la impresora, estilos.
  pantallas/         ← Apertura, Vender, Cobrar, Ticket, Ventas, Gastos, Corte,
                       Catálogo, Vincular, Sincronización.
```

## Decisiones que vale la pena recordar

- **Dinero en centavos, siempre.** Nunca flotantes (`src/lib/dominio/dinero.ts`).
- **El precio se congela al agregar la línea.** Cambiar el catálogo no altera
  ventas ya hechas. Cambiar General ↔ Alumno antes de cobrar sí recalcula,
  excepto los precios capturados a mano.
- **El folio se asigna dentro de la misma transacción** que guarda la venta:
  dos ventas nunca comparten número.
- **El carrito sobrevive a una recarga** (se guarda en el navegador).
- **Una sola tablet y una sola caja.**
- **Inventario de la tienda física separado** del de la tienda en línea.
- **La hoja manda en productos, precios y existencias; la tablet manda en
  ventas, gastos y cortes.** La tablet nunca edita la hoja salvo para agregar
  lo que vendió.
- **Existencias = hoja − lo vendido sin subir.** La hoja manda la foto y marca
  lo subido en la misma respuesta; la tablet aplica las dos cosas en una sola
  transacción, así nunca descuenta una venta dos veces.
- **Cada captura de existencias tiene su propio ID** y se manda en orden desde
  una cola en la tablet: reintentar nunca duplica.
- **Un conteo viejo no se manda.** Antes de enviarlo suben las ventas; si el
  artículo se vendió después de contarlo, o pasaron más de 5 minutos sin salir,
  la app pide contar otra vez. Si la hoja sí lo recibió pero se perdió la
  respuesta, puede avisar que no se guardó; volver a contar no daña nada.
- **POST con `text/plain`** al Apps Script: evita la consulta previa de CORS,
  que Apps Script no contesta.
