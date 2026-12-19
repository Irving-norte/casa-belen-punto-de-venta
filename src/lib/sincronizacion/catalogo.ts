import { leerVinculacion } from '../db/hoja.repo'
import type { Categoria } from '../dominio/tipos'
import { ErrorDeHoja, llamarHoja } from './cliente'
import { sincronizar } from './sincronizar'
import type { DatosExistencias, ProductoAGuardar, ProductoDeHoja, RechazadoDeExistencias, RenglonDeInventario } from './protocolo'

/**
 * Catálogo desde la pantalla Catálogo (protocolo 3): se lee y se guarda
 * directo en la hoja, solo con internet. Nada se guarda en la tablet para
 * mandar después: si no hay internet, no se edita.
 */

export interface CatalogoEditable {
  categorias: Categoria[]
  productos: ProductoDeHoja[]
  /** Cuándo se leyó (ms). */
  leidoEn: number
}

async function conexion() {
  if (!navigator.onLine) throw new ErrorDeHoja('sin-conexion', 'Sin internet: el catálogo solo se edita con conexión')
  const vinculacion = await leerVinculacion()
  if (!vinculacion) throw new ErrorDeHoja('sin-clave', 'Esta tablet no está vinculada con la hoja')
  return vinculacion
}

export async function leerCatalogoEditable(): Promise<CatalogoEditable> {
  const r = await llamarHoja(await conexion(), 'catalogo')
  if (!r.categorias || !r.productos) throw new ErrorDeHoja('respuesta', 'La hoja no mandó el catálogo')
  return { categorias: r.categorias, productos: r.productos, leidoEn: Date.now() }
}

export type ResultadoGuardado =
  | { estado: 'guardado'; producto: ProductoDeHoja; productos: ProductoDeHoja[]; existenciasNuevas: number }
  /** El producto cambió en la hoja desde que se abrió: `actual` es como está ahora. */
  | { estado: 'conflicto'; actual: ProductoDeHoja }

export async function guardarProducto(datos: ProductoAGuardar): Promise<ResultadoGuardado> {
  try {
    const r = await llamarHoja(await conexion(), 'producto', datos)
    if (!r.producto) throw new ErrorDeHoja('respuesta', 'La hoja no confirmó el producto')
    // La venta usa su propio catálogo: se baja ya, para que el cambio se vea al vender.
    void sincronizar()
    return { estado: 'guardado', producto: r.producto, productos: r.productos ?? [], existenciasNuevas: r.existenciasNuevas ?? 0 }
  } catch (e) {
    if (e instanceof ErrorDeHoja && e.tipo === 'conflicto' && e.detalle?.producto) {
      return { estado: 'conflicto', actual: e.detalle.producto }
    }
    throw e
  }
}

export interface ResultadoExistencias {
  inventario: RenglonDeInventario[]
  /** Operaciones y mínimos que la hoja no pudo registrar, con su motivo. */
  rechazados: RechazadoDeExistencias[]
  operacionesAceptadas: string[]
  minimosAceptados: string[]
}

export async function leerInventario(): Promise<RenglonDeInventario[]> {
  const r = await llamarHoja(await conexion(), 'inventario')
  if (!r.inventario) throw new ErrorDeHoja('respuesta', 'La hoja no mandó las existencias')
  return r.inventario
}

/** Registra entradas, conteos y mínimos de la tienda directo en la hoja. */
export async function registrarExistencias(datos: DatosExistencias): Promise<ResultadoExistencias> {
  const r = await llamarHoja(await conexion(), 'existencias', datos)
  if (!r.inventario) throw new ErrorDeHoja('respuesta', 'La hoja no confirmó el registro')
  return {
    inventario: r.inventario,
    rechazados: (r.rechazados ?? []) as RechazadoDeExistencias[],
    operacionesAceptadas: r.aceptados?.operaciones ?? [],
    minimosAceptados: r.aceptados?.minimos ?? [],
  }
}
