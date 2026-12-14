import { db } from './db'
import type { Caja, Gasto, LineaVenta, Pago, TipoCliente, Venta } from '../dominio/tipos'
import { calcularCorte, type ApartadosDelCorte } from '../dominio/corte'
import { totalDe } from '../dominio/carrito'
import { abonado } from '../dominio/pagos'

const CLAVE_FOLIO = 'siguienteFolio'

export async function cajaAbierta(): Promise<Caja | undefined> {
  const cajas = await db.cajas.orderBy('abiertaEn').reverse().toArray()
  return cajas.find((c) => c.cerradaEn == null)
}

export async function abrirCaja(fondoInicial: number): Promise<Caja> {
  if (!Number.isInteger(fondoInicial) || fondoInicial < 0) {
    throw new Error('El fondo inicial no es válido')
  }
  return db.transaction('rw', db.cajas, async () => {
    if (await cajaAbierta()) throw new Error('Ya hay una caja abierta')
    const caja: Caja = {
      id: crypto.randomUUID(),
      abiertaEn: Date.now(),
      fondoInicial,
      sincronizada: 0,
    }
    await db.cajas.add(caja)
    return caja
  })
}

/**
 * Siguiente número de una serie (folio de ventas, de apartados). Solo dentro
 * de una transacción que incluya `db.meta`: así dos registros nunca comparten número.
 */
export async function siguienteNumero(clave: string): Promise<number> {
  const registro = await db.meta.get(clave)
  const numero = typeof registro?.valor === 'number' ? registro.valor : 1
  await db.meta.put({ clave, valor: numero + 1 })
  return numero
}

export interface DatosVenta {
  tipoCliente: TipoCliente
  lineas: LineaVenta[]
  pagos: Pago[]
  cambio: number
  /** Solo al entregar un apartado. */
  apartadoId?: string
}

/**
 * Guarda una venta cobrada. El folio se asigna dentro de la misma
 * transacción, así dos ventas nunca comparten número.
 */
export async function guardarVenta(datos: DatosVenta): Promise<Venta> {
  const total = totalDe(datos.lineas)
  if (datos.lineas.length === 0) throw new Error('La venta no tiene productos')
  if (abonado(datos.pagos) !== total) throw new Error('Los pagos no cubren el total')

  return db.transaction('rw', db.cajas, db.ventas, db.meta, async () => {
    const caja = await cajaAbierta()
    if (!caja) throw new Error('No hay caja abierta')

    const folio = await siguienteNumero(CLAVE_FOLIO)

    const venta: Venta = {
      id: crypto.randomUUID(),
      folio,
      cajaId: caja.id,
      creadaEn: Date.now(),
      tipoCliente: datos.tipoCliente,
      lineas: datos.lineas,
      total,
      pagos: datos.pagos,
      cambio: datos.cambio,
      ...(datos.apartadoId ? { apartadoId: datos.apartadoId } : {}),
      sincronizada: 0,
    }
    await db.ventas.add(venta)
    return venta
  })
}

/** Solo anota la hora: la venta ya está cerrada y no cambia. */
export async function marcarTicketImpreso(ventaId: string): Promise<void> {
  await db.ventas.update(ventaId, { ticketImpresoEn: Date.now() })
}

export async function registrarGasto(concepto: string, monto: number, nota?: string): Promise<Gasto> {
  const limpio = concepto.trim()
  if (!limpio) throw new Error('Escribe el concepto del gasto')
  if (!Number.isInteger(monto) || monto <= 0) throw new Error('Escribe un monto mayor a cero')

  return db.transaction('rw', db.cajas, db.gastos, async () => {
    const caja = await cajaAbierta()
    if (!caja) throw new Error('No hay caja abierta')
    const gasto: Gasto = {
      id: crypto.randomUUID(),
      cajaId: caja.id,
      creadoEn: Date.now(),
      concepto: limpio,
      monto,
      ...(nota?.trim() ? { nota: nota.trim() } : {}),
      sincronizado: 0,
    }
    await db.gastos.add(gasto)
    return gasto
  })
}

/** Lo de los apartados que entra al corte de una caja (también lo usa la pantalla de Corte). */
export async function apartadosDeCaja(cajaId: string): Promise<ApartadosDelCorte> {
  const abonos = await db.abonos.where('cajaId').equals(cajaId).toArray()
  const canceladosAqui = (await db.apartados.where('estado').equals('cancelado').toArray()).filter(
    (a) => a.canceladoCajaId === cajaId,
  )
  let retenidos = 0
  for (const a of canceladosAqui) {
    retenidos += (await db.abonos.where('apartadoId').equals(a.id).toArray()).reduce((s, x) => s + x.monto, 0)
  }
  return { abonos, retenidos }
}

export async function cerrarCaja(efectivoContado: number): Promise<Caja> {
  if (!Number.isInteger(efectivoContado) || efectivoContado < 0) {
    throw new Error('El efectivo contado no es válido')
  }
  return db.transaction('rw', [db.cajas, db.ventas, db.gastos, db.apartados, db.abonos], async () => {
    const caja = await cajaAbierta()
    if (!caja) throw new Error('No hay caja abierta')
    const [ventas, gastos, apartados] = await Promise.all([
      db.ventas.where('cajaId').equals(caja.id).toArray(),
      db.gastos.where('cajaId').equals(caja.id).toArray(),
      apartadosDeCaja(caja.id),
    ])
    const cerrada: Caja = {
      ...caja,
      cerradaEn: Date.now(),
      corte: calcularCorte(caja, ventas, gastos, efectivoContado, apartados),
      sincronizada: 0,
    }
    await db.cajas.put(cerrada)
    return cerrada
  })
}
