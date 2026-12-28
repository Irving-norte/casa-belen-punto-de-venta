import { db } from './db'
import type { Abono, Apartado, Caja, Catalogo, Categoria, EstadoReporte, Existencias, Gasto, Venta } from '../dominio/tipos'
import type {
  AbonoParaHoja,
  ApartadoParaHoja,
  CajaParaHoja,
  ErrorDeCatalogo,
  GastoParaHoja,
  Pendientes,
  ProductoDeHoja,
  Rechazado,
  RenglonDeInventario,
  RespuestaOk,
  VentaParaHoja,
} from '../sincronizacion/protocolo'
import { validarCatalogo, validarExistencias, validarProduccion, validarReportes } from '../sincronizacion/validar'

/**
 * Lo que la tablet guarda de la hoja de inventario (tabla `meta`):
 * con qué hoja está vinculada, el último catálogo y existencias recibidos,
 * y cómo le fue en la última sincronización.
 */

export const CLAVES_HOJA = {
  vinculacion: 'hoja:vinculacion',
  catalogo: 'hoja:catalogo',
  existencias: 'hoja:existencias',
  estado: 'hoja:estado',
  catalogoEditable: 'hoja:catalogo-editable',
  inventario: 'hoja:inventario',
  /** Capturas de Existencias por mandar (ver cola.repo.ts). */
  cola: 'hoja:cola-existencias',
} as const

/** Lo que es de una hoja en particular: se borra al desvincular o al cambiar de hoja. */
const DE_LA_HOJA = [CLAVES_HOJA.existencias, CLAVES_HOJA.estado, CLAVES_HOJA.catalogoEditable, CLAVES_HOJA.inventario]

export interface Vinculacion {
  url: string
  clave: string
  /** Nombre del archivo de Google Sheets. */
  hoja: string
  vinculadaEn: number
}

export interface CatalogoDeHoja {
  catalogo: Catalogo
  errores: ErrorDeCatalogo[]
  /** Productos que la tablet descartó por venir mal formados. */
  descartados: number
  generadoEn: number
}

export interface ExistenciasDeHoja {
  existencias: Existencias
  generadoEn: number
  /** Cuándo llegaron a la tablet (reloj de la tablet, para compararlas con el inventario). */
  recibidoEn?: number
}

/** Última lectura de la hoja para la pantalla Catálogo. */
export interface LecturaGuardada {
  /** Cuándo se pidió (reloj de la tablet). */
  pedidoEn: number
  /** Desde cuándo se sabe que ya no sirve: se vuelve a pedir. */
  vencidoDesde?: number
}

export interface CatalogoGuardado extends LecturaGuardada {
  categorias: Categoria[]
  productos: ProductoDeHoja[]
}

export interface InventarioGuardado extends LecturaGuardada {
  inventario: RenglonDeInventario[]
}

/** Cuánto se usa una lectura sin volver a pedirla. */
const VIGENCIA_MS = 3 * 60_000

export function estaVigente(l: LecturaGuardada | undefined): boolean {
  if (!l || (l.vencidoDesde ?? 0) > l.pedidoEn) return false
  const edad = Date.now() - l.pedidoEn
  return edad >= 0 && edad < VIGENCIA_MS
}

export interface EstadoSincronizacion {
  ultimoIntento?: number
  ultimoExito?: number
  error?: { tipo: string; mensaje: string; en: number }
  rechazados: Rechazado[]
}

async function leer<T>(clave: string): Promise<T | undefined> {
  return (await db.meta.get(clave))?.valor as T | undefined
}

export const leerVinculacion = () => leer<Vinculacion>(CLAVES_HOJA.vinculacion)
export const leerCatalogoDeHoja = () => leer<CatalogoDeHoja>(CLAVES_HOJA.catalogo)
export const leerExistenciasDeHoja = () => leer<ExistenciasDeHoja>(CLAVES_HOJA.existencias)
export const leerEstado = async (): Promise<EstadoSincronizacion> =>
  (await leer<EstadoSincronizacion>(CLAVES_HOJA.estado)) ?? { rechazados: [] }

export const leerCatalogoGuardado = () => leer<CatalogoGuardado>(CLAVES_HOJA.catalogoEditable)
export const leerInventarioGuardado = () => leer<InventarioGuardado>(CLAVES_HOJA.inventario)

/**
 * Guarda una lectura, salvo que ya haya una más nueva (una respuesta lenta no
 * revierte lo recién guardado) o que la tablet ya no esté vinculada con esa hoja.
 */
async function guardarLectura<T extends LecturaGuardada>(clave: string, url: string, nueva: T): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    if ((await leerVinculacion())?.url !== url) return
    const actual = await leer<LecturaGuardada>(clave)
    const corte = actual ? Math.max(actual.pedidoEn, actual.vencidoDesde ?? 0) : 0
    // Un corte en el futuro es un reloj que se atrasó: no bloquea para siempre.
    if (nueva.pedidoEn < corte && corte <= Date.now()) return
    await db.meta.put({ clave, valor: nueva })
  })
}

export const guardarCatalogoGuardado = (url: string, lectura: CatalogoGuardado) =>
  guardarLectura(CLAVES_HOJA.catalogoEditable, url, lectura)

export const guardarInventarioGuardado = (url: string, lectura: InventarioGuardado) =>
  guardarLectura(CLAVES_HOJA.inventario, url, lectura)

/** Cambia los productos guardados con lo que contestó la hoja al guardar uno. */
export async function cambiarProductosGuardados(
  url: string,
  cambiar: (productos: ProductoDeHoja[]) => ProductoDeHoja[],
): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const actual = await leerCatalogoGuardado()
    if (!actual) return
    await guardarCatalogoGuardado(url, { categorias: actual.categorias, productos: cambiar(actual.productos), pedidoEn: Date.now() })
  })
}

/** Un producto cambió: los renglones de Existencias guardados ya pueden no ser esos. */
export async function vencerInventarioGuardado(): Promise<void> {
  await db.meta
    .where('clave')
    .equals(CLAVES_HOJA.inventario)
    .modify((r) => {
      ;(r.valor as InventarioGuardado).vencidoDesde = Date.now()
    })
}

export async function guardarVinculacion(v: Vinculacion): Promise<void> {
  const anterior = await leerVinculacion()
  await db.transaction('rw', db.meta, async () => {
    await db.meta.put({ clave: CLAVES_HOJA.vinculacion, valor: v })
    // Las existencias, el estado y lo leído para Catálogo son de la hoja anterior.
    if (anterior && anterior.url !== v.url) {
      await db.meta.bulkDelete(DE_LA_HOJA)
    }
    // Lo capturado para otra hoja no vale en esta (al desvincular se conserva, como las ventas).
    await db.meta
      .where('clave')
      .equals(CLAVES_HOJA.cola)
      .modify((r) => {
        r.valor = (r.valor as { url: string }[]).filter((c) => c.url === v.url)
      })
  })
}

/** Deja de sincronizar. Lo pendiente se queda en la tablet; el catálogo también. */
export async function desvincular(): Promise<void> {
  await db.meta.bulkDelete([CLAVES_HOJA.vinculacion, ...DE_LA_HOJA])
}

export async function actualizarEstado(cambio: Partial<EstadoSincronizacion>): Promise<void> {
  const actual = await leerEstado()
  const nuevo: EstadoSincronizacion = { ...actual, ...cambio }
  if ('error' in cambio && cambio.error === undefined) delete nuevo.error
  await db.meta.put({ clave: CLAVES_HOJA.estado, valor: nuevo })
}

// ---------------------------------------------------------------------------
// Pendientes de subir
// ---------------------------------------------------------------------------

function ventaParaHoja(v: Venta): VentaParaHoja {
  // Lo del ticket se queda en la tablet (y el teléfono de ventas viejas, nunca sale).
  const { sincronizada: _s, ticketImpresoEn: _i, telefonoCliente: _t, ticketEnviadoEn: _e, ...resto } = v
  return resto
}

function gastoParaHoja(g: Gasto): GastoParaHoja {
  const { sincronizado: _s, ...resto } = g
  return resto
}

function apartadoParaHoja(a: Apartado): ApartadoParaHoja {
  // Producción, comprobante y caja de la cancelación son de la tablet. El teléfono SÍ sube,
  // pero solo en este registro (la pestaña «Apartados»): nunca en ventas, tickets ni correo.
  const { sincronizado: _s, produccion: _p, comprobanteImpresoEn: _c, canceladoEn: _e, canceladoCajaId: _k, ...resto } = a
  return resto
}

function abonoParaHoja(a: Abono): AbonoParaHoja {
  const { sincronizado: _s, ...resto } = a
  return resto
}

function cajaParaHoja(c: Caja): CajaParaHoja {
  // Lo del reporte lo dice la hoja: no se sube.
  const { sincronizada: _s, reporte: _r, ...resto } = c
  return resto
}

/** Una caja solo se sube cuando ya tiene corte. */
const cajaLista = (c: Caja) => c.cerradaEn != null && !!c.corte

export async function contarPendientes(): Promise<{
  ventas: number
  gastos: number
  cajas: number
  apartados: number
  total: number
}> {
  const [ventas, gastos, cajas, apartados, abonos] = await Promise.all([
    db.ventas.where('sincronizada').equals(0).count(),
    db.gastos.where('sincronizado').equals(0).count(),
    db.cajas.where('sincronizada').equals(0).filter(cajaLista).count(),
    db.apartados.where('sincronizado').equals(0).count(),
    db.abonos.where('sincronizado').equals(0).count(),
  ])
  // Apartados y abonos se cuentan juntos: para la vendedora es «un apartado por subir».
  const deApartados = apartados + abonos
  return { ventas, gastos, cajas, apartados: deApartados, total: ventas + gastos + cajas + deApartados }
}

export async function ventasSinSubir(): Promise<Venta[]> {
  return db.ventas.where('sincronizada').equals(0).toArray()
}

/**
 * Lo siguiente por subir: hasta `maxVentas` ventas (las más viejas primero),
 * todos los gastos y todas las cajas cerradas. `excluir` deja fuera lo que la
 * hoja ya rechazó en esta misma sincronización.
 */
export async function tomarPendientes(
  maxVentas: number,
  excluir: ReadonlySet<string>,
): Promise<{ datos: Pendientes; hayMasVentas: boolean }> {
  const fuera = <T extends { id: string }>(x: T) => !excluir.has(x.id)
  const [ventas, gastos, cajas, apartados, abonos] = await Promise.all([
    db.ventas.where('sincronizada').equals(0).sortBy('creadaEn'),
    db.gastos.where('sincronizado').equals(0).sortBy('creadoEn'),
    db.cajas.where('sincronizada').equals(0).filter(cajaLista).sortBy('abiertaEn'),
    db.apartados.where('sincronizado').equals(0).sortBy('folio'),
    db.abonos.where('sincronizado').equals(0).sortBy('creadoEn'),
  ])
  const porSubir = ventas.filter(fuera)
  const enEstaLlamada = porSubir.slice(0, maxVentas)
  const ventasQueSuben = new Set(enEstaLlamada.map((v) => v.id))
  const reportes = await reportesPorConsultar()

  // La hoja rechaza una entrega cuya venta aún no llega y un abono cuyo apartado
  // aún no llega: se mandan hasta que su base ya esté arriba (o vaya en esta misma llamada).
  const ventasSubidas = new Set((await db.ventas.where('sincronizada').equals(1).primaryKeys()) as string[])
  const apartadosLibres = apartados.filter(fuera)
  const apartadosQueSuben = apartadosLibres.filter(
    (a) => a.estado !== 'entregado' || (!!a.ventaId && (ventasQueSuben.has(a.ventaId) || ventasSubidas.has(a.ventaId))),
  )
  const idsApartadosQueSuben = new Set(apartadosQueSuben.map((a) => a.id))
  const idsApartadosYaSubidos = new Set(
    ((await db.apartados.where('sincronizado').equals(1).primaryKeys()) as string[]).concat(
      // Un apartado cambiado (sincronizado = 0) que ya estuvo en la hoja tiene abonos subidos.
      (await db.abonos.where('sincronizado').equals(1).toArray()).map((x) => x.apartadoId),
    ),
  )
  const abonosQueSuben = abonos
    .filter(fuera)
    .filter((b) => idsApartadosQueSuben.has(b.apartadoId) || idsApartadosYaSubidos.has(b.apartadoId))

  const diferidos = apartadosLibres.length - apartadosQueSuben.length
  const abonosLibres = abonos.filter(fuera).length
  return {
    datos: {
      ventas: enEstaLlamada.map(ventaParaHoja),
      gastos: gastos.filter(fuera).map(gastoParaHoja),
      cajas: cajas.filter(fuera).map(cajaParaHoja),
      ...(apartadosQueSuben.length ? { apartados: apartadosQueSuben.map(apartadoParaHoja) } : {}),
      ...(abonosQueSuben.length ? { abonos: abonosQueSuben.map(abonoParaHoja) } : {}),
      ...(reportes.length ? { reportes } : {}),
    },
    hayMasVentas: porSubir.length > maxVentas || diferidos > 0 || abonosLibres > abonosQueSuben.length,
  }
}

/**
 * El último corte ya subido, mientras la tablet no sepa si su reporte ya
 * salió (la hoja lo manda cuando le llegan todas las ventas del corte).
 */
async function reportesPorConsultar(): Promise<string[]> {
  const ultima = (await db.cajas.orderBy('abiertaEn').reverse().toArray()).find(cajaLista)
  if (!ultima || ultima.sincronizada !== 1) return []
  return !ultima.reporte || ultima.reporte.estado === 'pendiente' ? [ultima.id] : []
}

/** Guarda lo que dijo la hoja del reporte de una caja. */
export async function guardarReporte(cajaId: string, reporte: EstadoReporte): Promise<void> {
  await db.cajas.update(cajaId, { reporte })
}

/**
 * Marca como subido lo que la hoja aceptó y guarda el catálogo y las
 * existencias que mandó, en una sola transacción: así las existencias nunca
 * cuentan dos veces una venta (en la hoja y como pendiente).
 */
export async function aplicarRespuesta(r: RespuestaOk, enviado?: Pendientes): Promise<void> {
  const catalogo = r.catalogo ? validarCatalogo(r.catalogo) : null
  const existencias = r.existencias ? validarExistencias(r.existencias) : null
  const reportes = validarReportes(r.reportes)
  const produccion = validarProduccion(r.apartados)
  const generadoEn = r.generadoEn ?? Date.now()

  await db.transaction('rw', [db.ventas, db.gastos, db.cajas, db.apartados, db.abonos, db.meta], async () => {
    if (r.aceptados) {
      await db.ventas.where('id').anyOf(r.aceptados.ventas).modify({ sincronizada: 1 })
      await db.gastos.where('id').anyOf(r.aceptados.gastos).modify({ sincronizado: 1 })
      await db.cajas.where('id').anyOf(r.aceptados.cajas).filter(cajaLista).modify({ sincronizada: 1 })
      // Un apartado que cambió mientras subía (p. ej. se canceló justo entonces) se queda
      // pendiente para volver a subirlo: solo se marca el que sigue igual a lo enviado.
      const mandados = new Map((enviado?.apartados ?? []).map((a) => [a.id, a]))
      await db
        .apartados
        .where('id')
        .anyOf(r.aceptados.apartados ?? [])
        .filter((a) => {
          const m = mandados.get(a.id)
          return (
            !m ||
            (m.estado === a.estado &&
              m.precioAcordado === a.precioAcordado &&
              m.fechaEntrega === a.fechaEntrega &&
              m.ventaId === a.ventaId)
          )
        })
        .modify({ sincronizado: 1 })
      await db.abonos.where('id').anyOf(r.aceptados.abonos ?? []).modify({ sincronizado: 1 })
    }
    // Lo que marcó la dueña en «Producción»: solo de los apartados abiertos.
    for (const [apartadoId, valor] of Object.entries(produccion)) {
      await db.apartados.where('id').equals(apartadoId).filter((a) => a.estado === 'abierto').modify({ produccion: valor })
    }
    for (const [cajaId, reporte] of Object.entries(reportes)) await db.cajas.update(cajaId, { reporte })
    if (catalogo) {
      const valor: CatalogoDeHoja = { ...catalogo, generadoEn }
      await db.meta.put({ clave: CLAVES_HOJA.catalogo, valor })
    }
    if (existencias) {
      const valor: ExistenciasDeHoja = { existencias, generadoEn, recibidoEn: Date.now() }
      await db.meta.put({ clave: CLAVES_HOJA.existencias, valor })
    }
  })
}
