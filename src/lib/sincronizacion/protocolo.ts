import type {
  Abono,
  Apartado,
  Caja,
  Catalogo,
  Categoria,
  EstadoReporte,
  Existencias,
  Gasto,
  Precio,
  ProduccionApartado,
  Venta,
} from '../dominio/tipos'
import type { Entorno } from '../entorno'

/**
 * Lo que se dicen la tablet y el Apps Script de la hoja
 * (apps-script/Codigo.gs). Si cambia la forma, sube la versión en los dos.
 *
 * La tablet manda POST con cuerpo text/plain (JSON): así el navegador no
 * hace la consulta previa de CORS, que Apps Script no contesta.
 */
export const VERSION_PROTOCOLO = 3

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
export type Accion = 'estado' | 'sincronizar' | 'reporte' | 'catalogo' | 'producto' | 'inventario' | 'existencias'

/** «producto»: lo que se guarda de un producto desde la pantalla Catálogo (protocolo 3). */
export interface ProductoAGuardar {
  /** Sin ID = producto nuevo (el script lo genera). */
  id?: string
  nombre: string
  categoriaId: string
  precio: Precio
  variantes: string[]
  activo: boolean
  /** «Actualizado» que tenía el producto al abrirlo (null si nadie lo había tocado). Solo al editar. */
  esperado?: number | null
  /** true = guardar aunque el producto haya cambiado en la hoja. */
  forzar?: boolean
}

/** «existencias»: una entrada o un conteo de la tienda. El ID evita duplicarla si la tablet reintenta. */
export interface OperacionDeExistencia {
  id: string
  clave: string
  tipo: 'entrada' | 'conteo'
  /** En la unidad del renglón (piezas, kg, m…). Entrada > 0; conteo ≥ 0. */
  cantidad: number
  nota?: string
}

export interface DatosExistencias {
  operaciones?: OperacionDeExistencia[]
  /** minimo: null = quitar el mínimo. */
  minimos?: { clave: string; minimo: number | null }[]
}

export type DatosPeticion = Pendientes | { cajaId: string } | ProductoAGuardar | DatosExistencias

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

/** Un producto de la hoja como lo ve la pantalla Catálogo: activo o no, con o sin error de precio. */
export interface ProductoDeHoja {
  id: string
  nombre: string
  categoriaId: string
  activo: boolean
  variantes: string[]
  /** Se llenan solo en la hoja (la app los muestra, no los edita). */
  articulo: string
  descuenta: string
  /** «Actualizado» de la hoja, en ms (null = nadie lo ha tocado). */
  actualizado: number | null
  precio?: Precio
  /** Por qué el precio de la hoja no sirve (el producto no se vende hasta corregirlo). */
  error?: string
}

/** Un renglón de la pestaña Existencias de la hoja (protocolo 3). */
export interface RenglonDeInventario {
  clave: string
  nombre: string
  variante: string
  unidad: string
  /** null = sin contar: la hoja todavía no sabe cuánto hay (no es 0). */
  existencia: number | null
  minimo: number | null
  /** Último conteo físico registrado, en ms (null = nunca). */
  ultimoConteo: number | null
}

export interface Rechazado {
  tipo: 'venta' | 'gasto' | 'caja' | 'apartado' | 'abono'
  id: string
  motivo: string
}

/** «existencias»: algo que la hoja no pudo registrar (una operación o un mínimo), con su motivo. */
export interface RechazadoDeExistencias {
  tipo: 'operacion' | 'minimo'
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
  aceptados?: {
    ventas: string[]
    gastos: string[]
    cajas: string[]
    apartados?: string[]
    abonos?: string[]
    /** «existencias»: IDs de las operaciones registradas y claves de los mínimos cambiados. */
    operaciones?: string[]
    minimos?: string[]
  }
  rechazados?: Rechazado[] | RechazadoDeExistencias[]
  catalogo?: Catalogo & { errores: ErrorDeCatalogo[] }
  existencias?: Existencias
  /** Lo que la dueña marcó en «Producción» de cada apartado abierto (por ID). */
  apartados?: Record<string, ProduccionApartado>
  /** Estado del reporte de las cajas subidas o consultadas (por ID de caja). */
  reportes?: Record<string, EstadoReporte>
  // Solo en «reporte»:
  reporte?: EstadoReporte
  // Solo en «catalogo» y «producto» (protocolo 3):
  categorias?: Categoria[]
  productos?: ProductoDeHoja[]
  /** «producto»: el producto ya guardado. */
  producto?: ProductoDeHoja
  /** «producto»: renglones nuevos de Existencias que nacieron por las variantes. */
  existenciasNuevas?: number
  /** «inventario» y «existencias»: todos los renglones de Existencias. */
  inventario?: RenglonDeInventario[]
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
  | 'producto'
  | 'no-existe'
  | 'conflicto'

export interface RespuestaFallo {
  ok: false
  error: ErrorDelScript
  mensaje: string
  /** «conflicto»: cómo está el producto ahora en la hoja. */
  producto?: ProductoDeHoja
}

export type Respuesta = RespuestaOk | RespuestaFallo
