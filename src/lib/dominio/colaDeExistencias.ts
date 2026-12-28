import { consumoDeLinea } from './existencias'
import { textoDeCantidad } from './inventario'
import type { Producto, Venta } from './tipos'

/**
 * Lo capturado en Existencias que la hoja todavía no confirma. Se manda en
 * segundo plano, en el orden en que se capturó.
 */

export type CambioEnCola =
  | { tipo: 'entrada' | 'conteo'; cantidad: number; nota?: string }
  | { tipo: 'minimo'; minimo: number | null }

export interface Captura {
  /** ID de la operación: el mismo en cada reintento, así la hoja no la duplica. */
  id: string
  /** La hoja para la que se capturó: nunca se manda a otra. */
  url: string
  clave: string
  titulo: string
  unidad: string
  creadaEn: number
  cambio: CambioEnCola
  /** No se guardó y espera una decisión. `recontar`: el conteo ya no vale. */
  rechazo?: { motivo: string; recontar: boolean }
}

/** Un conteo que no sale en este tiempo ya no dice lo que hay en el anaquel. */
export const VIGENCIA_DE_CONTEO_MS = 5 * 60_000

/** «+3 pzas» · «conteo 5 pzas» · «mínimo 7» · «sin mínimo». */
export function textoDeCambio(c: Pick<Captura, 'cambio' | 'unidad'>): string {
  const { cambio } = c
  if (cambio.tipo === 'minimo') return cambio.minimo === null ? 'sin mínimo' : `mínimo ${cambio.minimo}`
  const cantidad = textoDeCantidad(cambio.cantidad, c.unidad)
  return cambio.tipo === 'entrada' ? `+${cantidad}` : `conteo ${cantidad}`
}

/**
 * Agrega capturas al final. Un conteo o un mínimo nuevo reemplaza al anterior
 * de su renglón (pendiente o rechazado); las entradas se suman todas.
 */
export function conCapturas(cola: Captura[], nuevas: Captura[]): Captura[] {
  const reemplazada = (c: Captura) =>
    c.cambio.tipo !== 'entrada' &&
    nuevas.some((n) => n.url === c.url && n.clave === c.clave && n.cambio.tipo === c.cambio.tipo)
  return [...cola.filter((c) => !reemplazada(c)), ...nuevas]
}

/**
 * Los conteos que ya no se deben mandar, con su motivo: el artículo se vendió
 * después de contarlo (el conteo borraría esa venta) o tardó demasiado en salir.
 */
export function conteosQueYaNoValen(
  capturas: Captura[],
  ventas: Pick<Venta, 'creadaEn' | 'lineas'>[],
  buscarProducto: (id: string) => Producto | undefined,
  { hayVentasPorSubir, ahora = Date.now() }: { hayVentasPorSubir: boolean; ahora?: number },
): Map<string, string> {
  const resultado = new Map<string, string>()
  for (const c of capturas) {
    if (c.cambio.tipo !== 'conteo') continue
    const vendido = ventas.some(
      (v) =>
        v.creadaEn > c.creadaEn &&
        v.lineas.some((l) => consumoDeLinea(l, buscarProducto(l.productoId)).clave === c.clave),
    )
    if (vendido) resultado.set(c.id, 'Se vendió después de contarlo.')
    else if (ahora - c.creadaEn > VIGENCIA_DE_CONTEO_MS) {
      resultado.set(
        c.id,
        hayVentasPorSubir
          ? 'Pasaron más de 5 minutos con ventas por subir a la hoja.'
          : 'Pasaron más de 5 minutos sin poder mandarlo.',
      )
    }
  }
  return resultado
}
