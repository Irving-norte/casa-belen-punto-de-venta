import { db } from './db'
import { cajaAbierta, siguienteNumero } from './caja.repo'
import type { Abono, Apartado, FormaPago, Pago, Venta } from '../dominio/tipos'
import { FORMAS_ABONO, MAX_DESCRIPCION, anticipos, lineaDeEntrega, telefonoValido } from '../dominio/apartados'
import { abonado } from '../dominio/pagos'

const CLAVE_FOLIO_APARTADO = 'siguienteFolioApartado'
const CLAVE_FOLIO_VENTA = 'siguienteFolio'

const montoValido = (m: number) => Number.isInteger(m) && m > 0

function referenciaLimpia(referencia?: string) {
  const r = referencia?.trim()
  return r ? { referencia: r } : {}
}

function validarForma(forma: FormaPago) {
  if (!FORMAS_ABONO.includes(forma)) throw new Error('La forma de pago no es válida')
}

export interface DatosApartado {
  titulo: string
  descripcion?: string
  /** Centavos; opcional al registrar. */
  precioAcordado?: number
  cliente: string
  /** Lo que escribió el vendedor; se limpia a 10 dígitos. */
  telefono?: string
  fechaEntrega: number
  anticipo: { forma: FormaPago; monto: number; referencia?: string }
}

/**
 * Registra un apartado con su anticipo (obligatorio, mayor a cero). El
 * anticipo queda ligado a la caja abierta. El folio A-0001 se asigna dentro
 * de la misma transacción.
 */
export async function crearApartado(datos: DatosApartado): Promise<{ apartado: Apartado; abono: Abono }> {
  const titulo = datos.titulo.trim()
  const cliente = datos.cliente.trim()
  const descripcion = datos.descripcion?.trim()
  if (!titulo) throw new Error('Escribe qué es el pedido')
  if (!cliente) throw new Error('Escribe el nombre del cliente')
  if (descripcion && descripcion.length > MAX_DESCRIPCION) throw new Error('La descripción es muy larga')
  const telefono = telefonoValido(datos.telefono ?? '')
  if (telefono === undefined) throw new Error('El teléfono debe tener 10 dígitos')
  if (datos.precioAcordado != null && !montoValido(datos.precioAcordado)) throw new Error('El precio no es válido')
  if (!Number.isFinite(datos.fechaEntrega)) throw new Error('Elige la fecha de entrega')
  if (!montoValido(datos.anticipo.monto)) throw new Error('El anticipo debe ser mayor a cero')
  validarForma(datos.anticipo.forma)
  if (datos.precioAcordado != null && datos.anticipo.monto > datos.precioAcordado) {
    throw new Error('El anticipo no puede ser mayor al precio acordado')
  }

  return db.transaction('rw', [db.cajas, db.apartados, db.abonos, db.meta], async () => {
    const caja = await cajaAbierta()
    if (!caja) throw new Error('No hay caja abierta')
    const ahora = Date.now()
    const apartado: Apartado = {
      id: crypto.randomUUID(),
      folio: await siguienteNumero(CLAVE_FOLIO_APARTADO),
      creadoEn: ahora,
      cajaId: caja.id,
      titulo,
      ...(descripcion ? { descripcion } : {}),
      cliente,
      ...(telefono ? { telefono } : {}),
      ...(datos.precioAcordado != null ? { precioAcordado: datos.precioAcordado } : {}),
      fechaEntrega: datos.fechaEntrega,
      estado: 'abierto',
      sincronizado: 0,
    }
    const abono: Abono = {
      id: crypto.randomUUID(),
      apartadoId: apartado.id,
      cajaId: caja.id,
      creadoEn: ahora,
      forma: datos.anticipo.forma,
      monto: datos.anticipo.monto,
      ...referenciaLimpia(datos.anticipo.referencia),
      sincronizado: 0,
    }
    await db.apartados.add(apartado)
    await db.abonos.add(abono)
    return { apartado, abono }
  })
}

async function abierto(id: string): Promise<Apartado> {
  const apartado = await db.apartados.get(id)
  if (!apartado) throw new Error('No se encontró el apartado')
  if (apartado.estado !== 'abierto') throw new Error('Este apartado ya está cerrado')
  return apartado
}

/** Dinero que deja el cliente a cuenta; entra a la caja abierta. */
export async function agregarAbono(
  apartadoId: string,
  forma: FormaPago,
  monto: number,
  referencia?: string,
): Promise<Abono> {
  if (!montoValido(monto)) throw new Error('Escribe un monto mayor a cero')
  validarForma(forma)
  return db.transaction('rw', [db.cajas, db.apartados, db.abonos], async () => {
    const caja = await cajaAbierta()
    if (!caja) throw new Error('No hay caja abierta')
    const apartado = await abierto(apartadoId)
    const previos = anticipos(await db.abonos.where('apartadoId').equals(apartadoId).toArray())
    if (apartado.precioAcordado != null && previos + monto > apartado.precioAcordado) {
      throw new Error('Con ese abono se pasa del precio acordado')
    }
    const abono: Abono = {
      id: crypto.randomUUID(),
      apartadoId,
      cajaId: caja.id,
      creadoEn: Date.now(),
      forma,
      monto,
      ...referenciaLimpia(referencia),
      sincronizado: 0,
    }
    await db.abonos.add(abono)
    return abono
  })
}

/** Fija o corrige el precio acordado de un apartado abierto. */
export async function fijarPrecio(apartadoId: string, precio: number): Promise<void> {
  if (!montoValido(precio)) throw new Error('Escribe un precio mayor a cero')
  await db.transaction('rw', [db.apartados, db.abonos], async () => {
    await abierto(apartadoId)
    const previos = anticipos(await db.abonos.where('apartadoId').equals(apartadoId).toArray())
    if (precio < previos) throw new Error('El precio no puede ser menor a lo que el cliente ya dejó')
    await db.apartados.update(apartadoId, { precioAcordado: precio, sincronizado: 0 })
  })
}

export async function cambiarFechaEntrega(apartadoId: string, fechaEntrega: number): Promise<void> {
  if (!Number.isFinite(fechaEntrega)) throw new Error('Elige la fecha de entrega')
  await db.transaction('rw', db.apartados, async () => {
    await abierto(apartadoId)
    await db.apartados.update(apartadoId, { fechaEntrega, sincronizado: 0 })
  })
}

/**
 * Cancela un apartado abierto. El anticipo se queda en el negocio (no hay
 * devoluciones ni salida de efectivo) y cuenta como «retenido» en el corte de
 * la caja abierta.
 */
export async function cancelarApartado(apartadoId: string, motivo: string): Promise<void> {
  const limpio = motivo.trim()
  if (!limpio) throw new Error('Escribe el motivo de la cancelación')
  await db.transaction('rw', [db.cajas, db.apartados], async () => {
    const caja = await cajaAbierta()
    if (!caja) throw new Error('No hay caja abierta')
    await abierto(apartadoId)
    await db.apartados.update(apartadoId, {
      estado: 'cancelado',
      motivoCancelacion: limpio,
      canceladoEn: Date.now(),
      canceladoCajaId: caja.id,
      sincronizado: 0,
    })
  })
}

/**
 * Entrega el pedido: crea la venta con el anticipo aplicado (forma
 * `anticipo`) más lo que se cobre del saldo, y cierra el apartado. Todo en una
 * sola transacción: no puede quedar una venta sin entrega ni al revés.
 */
export async function entregarApartado(
  apartadoId: string,
  saldo: { pagos: Pago[]; cambio: number },
): Promise<Venta> {
  return db.transaction('rw', [db.cajas, db.apartados, db.abonos, db.ventas, db.meta], async () => {
    const caja = await cajaAbierta()
    if (!caja) throw new Error('No hay caja abierta')
    const apartado = await abierto(apartadoId)
    const precio = apartado.precioAcordado
    if (precio == null) throw new Error('Falta el precio acordado del pedido')
    const previos = anticipos(await db.abonos.where('apartadoId').equals(apartadoId).toArray())
    if (previos > precio) throw new Error('Lo que dejó el cliente es más que el precio: corrige el precio')
    if (saldo.pagos.some((p) => p.forma === 'anticipo')) throw new Error('Los pagos del saldo no son válidos')

    const pagos: Pago[] = [...(previos > 0 ? [{ forma: 'anticipo' as const, monto: previos }] : []), ...saldo.pagos]
    if (abonado(pagos) !== precio) throw new Error('Los pagos no cubren el total')

    const ahora = Date.now()
    const venta: Venta = {
      id: crypto.randomUUID(),
      folio: await siguienteNumero(CLAVE_FOLIO_VENTA),
      cajaId: caja.id,
      creadaEn: ahora,
      tipoCliente: 'general',
      lineas: [lineaDeEntrega(apartado, precio)],
      total: precio,
      pagos,
      cambio: saldo.cambio,
      apartadoId: apartado.id,
      sincronizada: 0,
    }
    await db.ventas.add(venta)
    await db.apartados.update(apartadoId, { estado: 'entregado', ventaId: venta.id, entregadoEn: ahora, sincronizado: 0 })
    return venta
  })
}

export async function marcarComprobanteImpreso(apartadoId: string): Promise<void> {
  await db.apartados.update(apartadoId, { comprobanteImpresoEn: Date.now() })
}
