import type { Abono, Apartado, FormaPago, LineaVenta, ProduccionApartado } from './tipos'
import { normalizarBusqueda } from '../formato'

/** «A-0001» */
export function folioApartado(folio: number): string {
  return `A-${String(folio).padStart(4, '0')}`
}

export const anticipos = (abonos: Abono[]): number => abonos.reduce((s, a) => s + a.monto, 0)

/** Lo que falta por cobrar; null si todavía no hay precio acordado. */
export function saldoDe(apartado: Pick<Apartado, 'precioAcordado'>, abonos: Abono[]): number | null {
  return apartado.precioAcordado == null ? null : Math.max(0, apartado.precioAcordado - anticipos(abonos))
}

export const ID_PRODUCTO_APARTADO = 'apartado:'

/** La línea de venta con que se cobra la entrega (no mueve existencias). */
export function lineaDeEntrega(apartado: Apartado, precio: number): LineaVenta {
  return {
    productoId: `${ID_PRODUCTO_APARTADO}${apartado.id}`,
    nombre: `Pedido ${folioApartado(apartado.folio)}: ${apartado.titulo}`,
    categoriaId: 'apartados',
    cantidad: 1,
    precioUnitario: precio,
    precioCapturado: false,
  }
}

// ---------- Fechas de entrega ----------

/** Mediodía local del día dado: evita que un cambio de hora mueva el día. */
export function mediodia(fecha: Date): number {
  return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate(), 12).getTime()
}

export function enDias(dias: number, desde = Date.now()): number {
  const f = new Date(desde)
  f.setDate(f.getDate() + dias)
  return mediodia(f)
}

/** «2026-12-15» (para el campo de fecha) ↔ mediodía local. */
export function fechaAMs(texto: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto)
  if (!m) return null
  const f = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(f.getTime()) ? null : mediodia(f)
}

export function msAFecha(ms: number): string {
  const f = new Date(ms)
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** «mié 16 dic» */
export function fechaEntregaCorta(ms: number): string {
  const f = new Date(ms)
  return `${DIAS[f.getDay()]} ${f.getDate()} ${MESES[f.getMonth()]}`
}

const inicioDelDia = (ms: number) => {
  const f = new Date(ms)
  return new Date(f.getFullYear(), f.getMonth(), f.getDate()).getTime()
}

/** Días desde hoy hasta la entrega (negativo = ya pasó). */
export function diasParaEntrega(fechaEntrega: number, ahora = Date.now()): number {
  return Math.round((inicioDelDia(fechaEntrega) - inicioDelDia(ahora)) / 86_400_000)
}

export interface AvisoApartado {
  /** El título del pedido. */
  titulo: string
  /** «Faltan 3 días · entrega jue 24 dic» */
  cuerpo: string
}

/** Lo que dice la notificación de un apartado: su título y los días que faltan con la fecha de entrega. */
export function avisoDeApartado(apartado: Pick<Apartado, 'titulo' | 'fechaEntrega'>, ahora = Date.now()): AvisoApartado {
  const dias = diasParaEntrega(apartado.fechaEntrega, ahora)
  const fecha = fechaEntregaCorta(apartado.fechaEntrega)
  const cuerpo =
    dias < 0
      ? `Vencido hace ${-dias} ${-dias === 1 ? 'día' : 'días'} · era para el ${fecha}`
      : dias === 0
        ? `Entrega hoy · ${fecha}`
        : dias === 1
          ? `Entrega mañana · ${fecha}`
          : `Faltan ${dias} días · entrega ${fecha}`
  return { titulo: apartado.titulo, cuerpo }
}

export type GrupoEntrega = 'vencidos' | 'hoy' | 'semana' | 'despues'

export const NOMBRE_GRUPO: Record<GrupoEntrega, string> = {
  vencidos: 'Vencidos',
  hoy: 'Hoy',
  semana: 'Esta semana',
  despues: 'Más adelante',
}

export function grupoDeEntrega(fechaEntrega: number, ahora = Date.now()): GrupoEntrega {
  const d = diasParaEntrega(fechaEntrega, ahora)
  return d < 0 ? 'vencidos' : d === 0 ? 'hoy' : d <= 7 ? 'semana' : 'despues'
}

/** Apartados abiertos agrupados por urgencia, cada grupo del más próximo al más lejano. */
export function agruparPorEntrega(apartados: Apartado[], ahora = Date.now()): { grupo: GrupoEntrega; apartados: Apartado[] }[] {
  const orden: GrupoEntrega[] = ['vencidos', 'hoy', 'semana', 'despues']
  return orden
    .map((grupo) => ({
      grupo,
      apartados: apartados
        .filter((a) => grupoDeEntrega(a.fechaEntrega, ahora) === grupo)
        .sort((a, b) => a.fechaEntrega - b.fechaEntrega || a.folio - b.folio),
    }))
    .filter((g) => g.apartados.length > 0)
}

/** Busca por folio, cliente o título (sin importar acentos ni mayúsculas). */
export function coincideBusqueda(apartado: Apartado, busqueda: string): boolean {
  const q = normalizarBusqueda(busqueda)
  if (!q) return true
  return normalizarBusqueda(`${folioApartado(apartado.folio)} ${apartado.cliente} ${apartado.titulo}`).includes(q)
}

export function textoProduccion(p: ProduccionApartado | undefined): string | null {
  return p === 'listo' ? 'Listo para entregar' : p === 'en-produccion' ? 'En producción' : null
}

// ---------- Validación de lo que se captura ----------

export const MAX_DESCRIPCION = 140

/** Solo dígitos; vacío = sin teléfono. Si se escribe, deben ser 10. */
export function telefonoValido(texto: string): string | null | undefined {
  const digitos = texto.replace(/\D/g, '')
  if (digitos === '') return null
  return digitos.length === 10 ? digitos : undefined
}

export const FORMAS_ABONO: FormaPago[] = ['efectivo', 'tarjeta', 'transferencia']
