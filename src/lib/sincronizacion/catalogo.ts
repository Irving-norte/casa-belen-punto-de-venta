import {
  cambiarProductosGuardados,
  guardarCatalogoGuardado,
  guardarInventarioGuardado,
  leerVinculacion,
  vencerInventarioGuardado,
} from '../db/hoja.repo'
import { ErrorDeHoja, llamarHoja } from './cliente'
import { sincronizar } from './sincronizar'
import type { DatosExistencias, ProductoAGuardar, ProductoDeHoja, RechazadoDeExistencias } from './protocolo'

/**
 * Catálogo desde la pantalla Catálogo (protocolo 3): se lee y se guarda
 * directo en la hoja, solo con internet. Los productos se guardan mientras se
 * espera; las existencias pasan por una cola (enviarCola.ts) que se manda en
 * segundo plano. Lo que se lee se guarda en la tablet, para pintar la pantalla
 * sin esperar a la hoja.
 */

async function conexion() {
  if (!navigator.onLine) throw new ErrorDeHoja('sin-conexion', 'Sin internet: el catálogo solo se edita con conexión')
  const vinculacion = await leerVinculacion()
  if (!vinculacion) throw new ErrorDeHoja('sin-clave', 'Esta tablet no está vinculada con la hoja')
  return vinculacion
}

const enVuelo = new Map<string, Promise<void>>()

/** Si ya se está leyendo lo mismo, se espera esa lectura en vez de pedir otra. */
function unaALaVez(clave: string, leer: () => Promise<void>): Promise<void> {
  let lectura = enVuelo.get(clave)
  if (!lectura) {
    lectura = leer().finally(() => enVuelo.delete(clave))
    enVuelo.set(clave, lectura)
  }
  return lectura
}

/** Lee el catálogo de la hoja y lo deja guardado en la tablet. */
export async function refrescarCatalogo(): Promise<void> {
  const vinculacion = await conexion()
  return unaALaVez(`catalogo ${vinculacion.url}`, async () => {
    const pedidoEn = Date.now()
    const r = await llamarHoja(vinculacion, 'catalogo')
    if (!r.categorias || !r.productos) throw new ErrorDeHoja('respuesta', 'La hoja no mandó el catálogo')
    await guardarCatalogoGuardado(vinculacion.url, { categorias: r.categorias, productos: r.productos, pedidoEn })
  })
}

export type ResultadoGuardado =
  | { estado: 'guardado'; producto: ProductoDeHoja; existenciasNuevas: number }
  /** El producto cambió en la hoja desde que se abrió: `actual` es como está ahora. */
  | { estado: 'conflicto'; actual: ProductoDeHoja }

export async function guardarProducto(datos: ProductoAGuardar): Promise<ResultadoGuardado> {
  const vinculacion = await conexion()
  try {
    const r = await llamarHoja(vinculacion, 'producto', datos)
    if (!r.producto) throw new ErrorDeHoja('respuesta', 'La hoja no confirmó el producto')
    const { productos } = r
    if (productos) await cambiarProductosGuardados(vinculacion.url, () => productos)
    await vencerInventarioGuardado()
    // La venta usa su propio catálogo: se baja ya, para que el cambio se vea al vender.
    void sincronizar()
    return { estado: 'guardado', producto: r.producto, existenciasNuevas: r.existenciasNuevas ?? 0 }
  } catch (e) {
    if (e instanceof ErrorDeHoja && e.tipo === 'conflicto' && e.detalle?.producto) {
      const actual = e.detalle.producto
      await cambiarProductosGuardados(vinculacion.url, (ps) => ps.map((p) => (p.id === actual.id ? actual : p)))
      return { estado: 'conflicto', actual }
    }
    throw e
  }
}

export interface ResultadoExistencias {
  /** Operaciones y mínimos que la hoja no pudo registrar, con su motivo. */
  rechazados: RechazadoDeExistencias[]
  operacionesAceptadas: string[]
  minimosAceptados: string[]
}

/** Lee las existencias de la tienda y las deja guardadas en la tablet. */
export async function refrescarInventario(): Promise<void> {
  const vinculacion = await conexion()
  return unaALaVez(`inventario ${vinculacion.url}`, async () => {
    const pedidoEn = Date.now()
    const r = await llamarHoja(vinculacion, 'inventario')
    if (!r.inventario) throw new ErrorDeHoja('respuesta', 'La hoja no mandó las existencias')
    await guardarInventarioGuardado(vinculacion.url, { inventario: r.inventario, pedidoEn })
  })
}

/** Registra entradas, conteos y mínimos de la tienda directo en la hoja. */
export async function registrarExistencias(datos: DatosExistencias): Promise<ResultadoExistencias> {
  const vinculacion = await conexion()
  const r = await llamarHoja(vinculacion, 'existencias', datos)
  if (!r.inventario) throw new ErrorDeHoja('respuesta', 'La hoja no confirmó el registro')
  await guardarInventarioGuardado(vinculacion.url, { inventario: r.inventario, pedidoEn: Date.now() })
  return {
    rechazados: (r.rechazados ?? []) as RechazadoDeExistencias[],
    operacionesAceptadas: r.aceptados?.operaciones ?? [],
    minimosAceptados: r.aceptados?.minimos ?? [],
  }
}
