import type { Existencias, Producto, Venta } from './tipos'
import { consumoDeLinea, formatearCantidad } from './existencias'
import type { RenglonDeInventario } from '../sincronizacion/protocolo'

/**
 * Existencias de la tienda en la pantalla Catálogo. Lo que dice la hoja
 * (suma de Movimientos) menos lo vendido en la tablet que todavía no sube.
 */

export type EstadoDeExistencia = 'sin-contar' | 'agotado' | 'reabastecer' | 'en-orden'

export interface RenglonMostrado extends RenglonDeInventario {
  /** Lo que hay según la hoja, menos ventas de la tablet sin subir. null = sin contar. */
  disponible: number | null
  estado: EstadoDeExistencia
}

export function estadoDe(disponible: number | null, minimo: number | null): EstadoDeExistencia {
  if (disponible === null) return 'sin-contar'
  if (disponible <= 0) return 'agotado'
  if (minimo !== null && disponible <= minimo) return 'reabastecer'
  return 'en-orden'
}

export const TEXTO_DE_ESTADO: Record<EstadoDeExistencia, string> = {
  'sin-contar': 'Sin contar',
  agotado: 'Agotado',
  reabastecer: 'Reabastecer',
  'en-orden': 'En orden',
}

const redondear = (n: number) => Math.round(n * 1000) / 1000

/**
 * Pone las cantidades de una sincronización más nueva que el inventario: esas
 * ya traen las ventas que la tablet subió y dejó de restar.
 */
export function conCantidadesDe(inventario: RenglonDeInventario[], existencias: Existencias): RenglonDeInventario[] {
  return inventario.map((r) => {
    const e = existencias[r.clave]
    return e ? { ...r, existencia: e.cantidad, unidad: e.unidad } : r
  })
}

/** Aplica a cada renglón las ventas que la tablet aún no sube y calcula su estado. */
export function renglonesMostrados(
  inventario: RenglonDeInventario[],
  ventasSinSubir: Pick<Venta, 'lineas'>[],
  buscarProducto: (id: string) => Producto | undefined,
): RenglonMostrado[] {
  const vendido = new Map<string, number>()
  for (const venta of ventasSinSubir) {
    for (const linea of venta.lineas) {
      const { clave, cantidad } = consumoDeLinea(linea, buscarProducto(linea.productoId))
      vendido.set(clave, (vendido.get(clave) ?? 0) + cantidad)
    }
  }
  return inventario.map((r) => {
    const disponible = r.existencia === null ? null : redondear(r.existencia - (vendido.get(r.clave) ?? 0))
    return { ...r, disponible, estado: estadoDe(disponible, r.minimo) }
  })
}

/** «12 pzas» · «1 pza» · «0.5 kg» · «800 g». */
export function textoDeCantidad(cantidad: number, unidad: string): string {
  if (unidad === 'pieza' || !unidad) return `${formatearCantidad({ cantidad, unidad })} ${cantidad === 1 ? 'pza' : 'pzas'}`
  return formatearCantidad({ cantidad, unidad })
}

/** «Nombre · Variante». */
export const tituloDeRenglon = (r: Pick<RenglonDeInventario, 'nombre' | 'variante'>) =>
  r.variante ? `${r.nombre} · ${r.variante}` : r.nombre

const DIA_MS = 24 * 60 * 60 * 1000

/** «Último conteo: hoy» · «ayer» · «hace 3 días» · «hace 2 semanas»; «Sin contar» si nunca. */
export function textoUltimoConteo(ms: number | null, ahora = Date.now()): string {
  if (ms === null) return 'Sin contar'
  const inicioDeHoy = new Date(ahora).setHours(0, 0, 0, 0)
  const dias = Math.max(0, Math.round((inicioDeHoy - new Date(ms).setHours(0, 0, 0, 0)) / DIA_MS))
  if (dias === 0) return 'Último conteo: hoy'
  if (dias === 1) return 'Último conteo: ayer'
  if (dias < 14) return `Último conteo: hace ${dias} días`
  if (dias < 60) return `Último conteo: hace ${Math.round(dias / 7)} semanas`
  return `Último conteo: hace ${Math.round(dias / 30)} meses`
}

/** Lo que queda de una operación, para la vista previa («quedará 17 · +13 pzas»). */
export function vistaPrevia(
  modo: 'entrada' | 'conteo',
  disponible: number | null,
  cantidad: number,
  unidad: string,
): { quedara: number; diferencia: number | null; texto: string } {
  const base = disponible ?? 0
  const quedara = redondear(modo === 'entrada' ? base + cantidad : cantidad)
  const diferencia = disponible === null && modo === 'conteo' ? null : redondear(quedara - base)
  const signo = diferencia === null ? '' : diferencia > 0 ? '+' : diferencia < 0 ? '−' : ''
  const delta = diferencia === null ? '' : ` · ${diferencia === 0 ? 'sin cambio' : `${signo}${textoDeCantidad(Math.abs(diferencia), unidad)}`}`
  const antes = disponible === null ? 'La hoja no tiene conteo' : `La hoja dice ${textoDeCantidad(disponible, unidad)}`
  return {
    quedara,
    diferencia,
    texto: `${antes} → quedará ${textoDeCantidad(quedara, unidad)}${delta}`,
  }
}
