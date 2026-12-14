// Todo el dinero va en ENTEROS de centavos (ver dinero.ts).

export type TipoCliente = 'general' | 'alumno'
export type FormaPago = 'efectivo' | 'tarjeta' | 'transferencia'
/**
 * Lo que puede tener un pago de una venta: además de las tres formas de
 * cobrar, `anticipo` = lo que el cliente ya había dejado en un apartado y se
 * aplica al entregarlo (no entra dinero a la caja en ese momento).
 */
export type FormaDePago = FormaPago | 'anticipo'

// ---------- Catálogo ----------

export interface Categoria {
  id: string
  nombre: string
}

/**
 * Cómo se resuelve el precio de un producto. Exactamente uno de tres:
 *  - fijo:     mismo precio para General y Alumno.
 *  - tarifas:  precio distinto para General y Alumno.
 *  - variable: el vendedor lo captura al vender; fuera de [mínimo, máximo]
 *              la app pide confirmar (no bloquea).
 */
export type Precio =
  | { tipo: 'fijo'; centavos: number }
  | { tipo: 'tarifas'; general: number; alumno: number }
  | { tipo: 'variable'; minimo: number; maximo: number }

export interface Producto {
  id: string
  categoriaId: string
  nombre: string
  precio: Precio
  /** Si existe, al vender se elige una (p. ej. el color de un pigmento). */
  variantes?: string[]
  /**
   * Existencia de la que sale. Vacío = el producto lleva la suya (por pieza).
   * Ej.: «Soya APF 1 kg» y «Soya APF ½ kg» salen del artículo «Soya APF».
   */
  articulo?: string
  /** Cuánto resta cada pieza vendida de esa existencia, en su unidad (p. ej. 0.5 kg). Vacío = 1. */
  descuenta?: number
}

export interface Catalogo {
  categorias: Categoria[]
  productos: Producto[]
}

/**
 * Existencias según la hoja, por clave (ver dominio/existencias.ts):
 * cantidad en piezas o en la unidad del artículo (g para las ceras).
 */
export type Existencias = Record<string, { cantidad: number; unidad: string }>

// ---------- Venta ----------

export interface LineaVenta {
  productoId: string
  nombre: string // congelado al vender
  categoriaId: string
  variante?: string
  cantidad: number // entero ≥ 1
  precioUnitario: number // centavos, congelado al agregar la línea
  /** true si el precio lo capturó el vendedor (producto variable). */
  precioCapturado: boolean
  /** true si se confirmó un precio fuera del rango del producto. */
  fueraDeRango?: boolean
}

export interface Pago {
  forma: FormaDePago
  /** Lo que este pago abona a la venta (sin incluir el cambio). */
  monto: number
  referencia?: string
}

export interface Venta {
  id: string
  folio: number
  cajaId: string
  creadaEn: number
  tipoCliente: TipoCliente
  lineas: LineaVenta[]
  total: number
  pagos: Pago[]
  /** Efectivo que entregó el cliente de más y se le regresó. */
  cambio: number
  /** Solo en la venta de una entrega: el apartado cuyo anticipo se aplicó. */
  apartadoId?: string
  /** Última vez que se imprimió su ticket (solo en la tablet; no va a la hoja). */
  ticketImpresoEn?: number
  /**
   * Solo en ventas de cuando el ticket se mandaba por WhatsApp. Ya no se
   * llenan; se siguen quitando al subir para que el teléfono nunca salga.
   */
  telefonoCliente?: string
  ticketEnviadoEn?: number
  sincronizada: 0 | 1
}

// ---------- Apartados (pedidos con anticipo) ----------

export type EstadoApartado = 'abierto' | 'entregado' | 'cancelado'

/** Lo que la dueña marcó en «Producción» de la hoja (vacío = sin marcar). */
export type ProduccionApartado = '' | 'en-produccion' | 'listo'

export interface Apartado {
  id: string
  /** Número de A-0001, A-0002… (propio, distinto al de las ventas). */
  folio: number
  creadoEn: number
  /** Caja en que se recibió el anticipo. */
  cajaId: string
  titulo: string
  descripcion?: string
  cliente: string
  /** 10 dígitos. Solo viaja a la pestaña «Apartados» de la hoja: nunca a ventas, tickets ni correo. */
  telefono?: string
  /** Centavos. Opcional al registrar; obligatorio al entregar. */
  precioAcordado?: number
  /** Día de entrega (mediodía local). */
  fechaEntrega: number
  estado: EstadoApartado
  ventaId?: string
  entregadoEn?: number
  motivoCancelacion?: string
  /** Solo en la tablet: cuándo y en qué caja se canceló (el anticipo queda retenido en esa caja). */
  canceladoEn?: number
  canceladoCajaId?: string
  /** Solo en la tablet: lo último que dijo la hoja de la producción. */
  produccion?: ProduccionApartado
  /** Solo en la tablet: última vez que se imprimió su comprobante. */
  comprobanteImpresoEn?: number
  sincronizado: 0 | 1
}

/** Dinero que el cliente deja a cuenta de un apartado (el primero es el anticipo). */
export interface Abono {
  id: string
  apartadoId: string
  cajaId: string
  creadoEn: number
  forma: FormaPago
  monto: number
  referencia?: string
  sincronizado: 0 | 1
}

// ---------- Caja ----------

export interface Gasto {
  id: string
  cajaId: string
  creadoEn: number
  concepto: string
  monto: number
  nota?: string
  sincronizado: 0 | 1
}

export interface Corte {
  numeroVentas: number
  ventasEfectivo: number
  ventasTarjeta: number
  ventasTransferencia: number
  /** Ventas cobradas + anticipo aplicado de los apartados entregados. */
  totalVentas: number
  gastos: number
  efectivoEsperado: number
  efectivoContado: number
  /** contado − esperado: positivo = sobrante, negativo = faltante. */
  diferencia: number
  // Apartados (cortes de antes de los apartados no los traen: cuentan como 0).
  /** Anticipos y abonos recibidos en esta caja, por forma de pago. */
  anticiposEfectivo?: number
  anticiposTarjeta?: number
  anticiposTransferencia?: number
  /** Anticipo de apartados entregados que se aplicó a ventas de esta caja (no entra dinero). */
  anticipoAplicado?: number
  /** Anticipos de apartados cancelados en esta caja: se quedan en el negocio. */
  anticiposRetenidos?: number
}

/**
 * Reporte del corte por correo, según la hoja (la hoja lo arma y lo manda a
 * su cuenta dueña al recibir el corte):
 *  - pendiente:  la hoja espera a que lleguen todas las ventas del corte.
 *  - enviado:    se mandó en `en`.
 *  - error:      el correo falló; se puede volver a intentar.
 *  - sin-enviar: corte de antes del reporte por correo (no se manda solo).
 */
export type EstadoReporte =
  | { estado: 'pendiente' }
  | { estado: 'enviado'; en: number }
  | { estado: 'error'; mensaje: string }
  | { estado: 'sin-enviar' }

export interface Caja {
  id: string
  abiertaEn: number
  fondoInicial: number
  cerradaEn?: number
  corte?: Corte
  /** Lo último que dijo la hoja del reporte por correo (solo en la tablet; no va a la hoja). */
  reporte?: EstadoReporte
  sincronizada: 0 | 1
}
