import type { Abono, Caja, Corte, Gasto, Venta } from './tipos'
import { totalPorForma } from './pagos'

/** Lo de los apartados que entra al corte. */
export interface ApartadosDelCorte {
  /** Abonos (anticipos incluidos) recibidos en esta caja. */
  abonos: Abono[]
  /** Anticipos de los apartados cancelados en esta caja (se quedan en el negocio). */
  retenidos: number
}

const SIN_APARTADOS: ApartadosDelCorte = { abonos: [], retenidos: 0 }

const suma = (abonos: Abono[], forma: Abono['forma']) =>
  abonos.filter((a) => a.forma === forma).reduce((s, a) => s + a.monto, 0)

/**
 * Efectivo esperado = fondo inicial + ventas en efectivo + anticipos en
 * efectivo − gastos. Las ventas en efectivo ya están netas de cambio (solo
 * cuenta lo abonado). El anticipo que se aplica al entregar un apartado NO
 * suma efectivo: ya se contó cuando se recibió.
 *
 * Total vendido = ventas cobradas + anticipo aplicado (lo que se entregó).
 */
export function calcularCorte(
  caja: Pick<Caja, 'fondoInicial'>,
  ventas: Venta[],
  gastos: Gasto[],
  efectivoContado: number,
  apartados: ApartadosDelCorte = SIN_APARTADOS,
): Corte {
  const pagos = ventas.flatMap((v) => v.pagos)
  const ventasEfectivo = totalPorForma(pagos, 'efectivo')
  const ventasTarjeta = totalPorForma(pagos, 'tarjeta')
  const ventasTransferencia = totalPorForma(pagos, 'transferencia')
  const anticipoAplicado = totalPorForma(pagos, 'anticipo')
  const anticiposEfectivo = suma(apartados.abonos, 'efectivo')
  const totalGastos = gastos.reduce((s, g) => s + g.monto, 0)
  const efectivoEsperado = caja.fondoInicial + ventasEfectivo + anticiposEfectivo - totalGastos

  return {
    numeroVentas: ventas.length,
    ventasEfectivo,
    ventasTarjeta,
    ventasTransferencia,
    totalVentas: ventasEfectivo + ventasTarjeta + ventasTransferencia + anticipoAplicado,
    gastos: totalGastos,
    efectivoEsperado,
    efectivoContado,
    diferencia: efectivoContado - efectivoEsperado,
    anticiposEfectivo,
    anticiposTarjeta: suma(apartados.abonos, 'tarjeta'),
    anticiposTransferencia: suma(apartados.abonos, 'transferencia'),
    anticipoAplicado,
    anticiposRetenidos: apartados.retenidos,
  }
}
