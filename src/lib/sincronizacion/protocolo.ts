import type { Abono, Apartado, Caja, Catalogo, EstadoReporte, Existencias, Gasto, ProduccionApartado, Venta } from '../dominio/tipos'
import type { Entorno } from '../entorno'

/**
 * Lo que se dicen la tablet y el Apps Script de la hoja
 * (apps-script/Codigo.gs). Si cambia la forma, sube la versión en los dos.
 *
 * La tablet manda POST con cuerpo text/plain (JSON): así el navegador no
 * hace la consulta previa de CORS, que Apps Script no contesta.
 */
export const VERSION_PROTOCOLO = 2

/** Lo que se sube de cada registro. Lo del ticket (y el teléfono de ventas viejas) NO sale de la tablet. */
export type VentaParaHoja = Omit<Venta, 'sincronizada' | 'ticketImpresoEn' | 'telefonoCliente' | 'ticketEnviadoEn'>
/** Lo que se queda en la tablet (producción, comprobante, caja de la cancelación) no sube. */
export type ApartadoParaHoja = Omit<
  Apartado,
  'sincronizado' | 'produccion' | 'comprobanteImpresoEn' | 'canceladoEn' | 'canceladoCajaId'
>
export type AbonoParaHoja = Omit<Abono, 'sincronizado'>
export type GastoParaHoja = Omit<Gasto, 'sincronizado'>
export type CajaParaHoja = Omit<Caja, 'sincronizada' | 'reporte'>

export interface Pendientes {
  ventas: VentaParaHoja[]
  gastos: GastoParaHoja[]
  cajas: CajaParaHoja[]
  /** Solo se mandan si hay (protocolo 2). */
  apartados?: ApartadoParaHoja[]
  abonos?: AbonoParaHoja[]
  /** Cajas ya subidas de las que la tablet aún no sabe si salió el reporte. */
  reportes?: string[]
}

/**
 * - estado:      ¿la hoja contesta? (al vincular)
 * - sincronizar: sube lo pendiente; regresa catálogo, existencias y reportes.
 * - reporte:     manda (otra vez) el reporte por correo de una caja.
 */
export type Accion = 'estado' | 'sincronizar' | 'reporte'

export type DatosPeticion = Pendientes | { cajaId: string }

export interface Peticion {
  version: number
  clave: string
  entorno: Entorno
  accion: Accion
  datos?: DatosPeticion
}

export interface ErrorDeCatalogo {
  pestana: string
  fila: number
  mensaje: string
}

export interface Rechazado {
  tipo: 'venta' | 'gasto' | 'caja' | 'apartado' | 'abono'
  id: string
  motivo: string
}

export interface RespuestaOk {
  ok: true
  version: number
  entorno: Entorno
  hoja: string
  // Solo en «sincronizar»:
  generadoEn?: number
  aceptados?: { ventas: string[]; gastos: string[]; cajas: string[]; apartados?: string[]; abonos?: string[] }
  rechazados?: Rechazado[]
  catalogo?: Catalogo & { errores: ErrorDeCatalogo[] }
  existencias?: Existencias
  /** Lo que la dueña marcó en «Producción» de cada apartado abierto (por ID). */
  apartados?: Record<string, ProduccionApartado>
  /** Estado del reporte de las cajas subidas o consultadas (por ID de caja). */
  reportes?: Record<string, EstadoReporte>
  // Solo en «reporte»:
  reporte?: EstadoReporte
}

/** Errores que reporta el script. */
export type ErrorDelScript =
  | 'clave'
  | 'entorno'
  | 'version'
  | 'sin-preparar'
  | 'sin-clave'
  | 'datos'
  | 'interno'
  | 'sin-corte'
  | 'correo'

export interface RespuestaFallo {
  ok: false
  error: ErrorDelScript
  mensaje: string
}

export type Respuesta = RespuestaOk | RespuestaFallo
