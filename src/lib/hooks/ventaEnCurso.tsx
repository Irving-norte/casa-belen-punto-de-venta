import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { LineaVenta, Pago, Producto, TipoCliente } from '../dominio/tipos'
import { agregar, cambiarCantidad, quitar, recalcularPorTipoCliente, totalDe } from '../dominio/carrito'
import { abonado } from '../dominio/pagos'
import { useCatalogo } from './catalogo'
import { PREFIJO_ALMACENAMIENTO } from '../entorno'

/** Máximo de ventas abiertas a la vez (pestañas «Venta 1», «Venta 2», «Venta 3»). */
export const MAXIMO_VENTAS = 3

/** Una venta en curso: su carrito y, si ya se empezó a cobrar, sus pagos. */
interface VentaAbierta {
  id: string
  /** Número de la etiqueta «Venta N»: el menor libre entre las abiertas. */
  numero: number
  tipoCliente: TipoCliente
  lineas: LineaVenta[]
  /** Pagos ya registrados (la venta se bloquea mientras haya alguno). */
  pagos: Pago[]
  cambio: number
}

/** Lo que ven las pestañas de cada venta. */
export interface ResumenVenta {
  id: string
  numero: number
  total: number
  piezas: number
  /** Cuánto falta por cobrar; solo si ya tiene pagos registrados. */
  falta: number | null
}

interface VentaEnCurso {
  // ----- La venta activa (la de la pestaña elegida) -----
  tipoCliente: TipoCliente
  lineas: LineaVenta[]
  total: number
  pagos: Pago[]
  cambio: number
  cambiarTipoCliente: (tipo: TipoCliente) => void
  agregarProducto: (producto: Producto, opciones?: { variante?: string; precioCapturado?: number }) => void
  cambiarCantidadLinea: (indice: number, cantidad: number) => void
  quitarLinea: (indice: number) => void
  /** Deja la venta activa vacía y sin pagos. */
  vaciar: () => void
  guardarCobro: (pagos: Pago[], cambio: number) => void
  /** La venta activa ya se guardó: se cierra su pestaña (o queda en blanco si era la única). */
  terminarActiva: () => void

  // ----- Todas las ventas abiertas -----
  ventas: ResumenVenta[]
  activaId: string
  /** Líneas de las demás ventas abiertas (para sumar lo que piden contra las existencias). */
  lineasDeOtras: LineaVenta[]
  /** Alguna venta ya tiene pagos registrados (no se puede cerrar la caja). */
  hayVentaCobrandose: boolean
  /** Piezas en todas las ventas abiertas. */
  piezasAbiertas: number
  nuevaVenta: () => boolean
  activarVenta: (id: string) => void
  cerrarVenta: (id: string) => void
}

const Contexto = createContext<VentaEnCurso | null>(null)

// Se guarda en el navegador para no perder las ventas si la app se recarga
// a media venta.
const CLAVE = `${PREFIJO_ALMACENAMIENTO}:ventas-en-curso`
// Antes había una sola venta en curso; se migra a «Venta 1».
const CLAVE_ANTERIOR = `${PREFIJO_ALMACENAMIENTO}:venta-en-curso`

interface Guardado {
  activaId: string
  ventas: VentaAbierta[]
}

function id(): string {
  return globalThis.crypto?.randomUUID?.() ?? `v-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function ventaNueva(numero: number): VentaAbierta {
  return { id: id(), numero, tipoCliente: 'general', lineas: [], pagos: [], cambio: 0 }
}

function numeroLibre(ventas: VentaAbierta[]): number {
  for (let n = 1; n <= MAXIMO_VENTAS; n++) if (!ventas.some((v) => v.numero === n)) return n
  return MAXIMO_VENTAS
}

function valida(v: unknown): v is VentaAbierta {
  const x = v as VentaAbierta
  return !!x && typeof x.id === 'string' && Array.isArray(x.lineas) && Array.isArray(x.pagos)
}

function leerGuardado(): Guardado {
  try {
    const crudo = localStorage.getItem(CLAVE)
    if (crudo) {
      const datos = JSON.parse(crudo) as Guardado
      const ventas = (datos.ventas ?? []).filter(valida).slice(0, MAXIMO_VENTAS)
      if (ventas.length > 0) {
        return { ventas, activaId: ventas.some((v) => v.id === datos.activaId) ? datos.activaId : ventas[0]!.id }
      }
    }
    const anterior = localStorage.getItem(CLAVE_ANTERIOR)
    if (anterior) {
      const datos = JSON.parse(anterior) as { tipoCliente: TipoCliente; lineas: LineaVenta[] }
      if (Array.isArray(datos.lineas)) {
        const v: VentaAbierta = { ...ventaNueva(1), tipoCliente: datos.tipoCliente ?? 'general', lineas: datos.lineas }
        return { ventas: [v], activaId: v.id }
      }
    }
  } catch {
    // almacenamiento no disponible o dato corrupto: se empieza vacío
  }
  const v = ventaNueva(1)
  return { ventas: [v], activaId: v.id }
}

export function ProveedorVentaEnCurso({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<Guardado>(leerGuardado)
  const { porId } = useCatalogo()

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE, JSON.stringify(estado))
      localStorage.removeItem(CLAVE_ANTERIOR)
    } catch {
      // sin almacenamiento: las ventas solo viven en memoria
    }
  }, [estado])

  /** Cambia solo la venta activa. */
  const sobreActiva = useCallback(
    (cambiar: (v: VentaAbierta) => VentaAbierta) =>
      setEstado((e) => ({ ...e, ventas: e.ventas.map((v) => (v.id === e.activaId ? cambiar(v) : v)) })),
    [],
  )

  const valor = useMemo<VentaEnCurso>(() => {
    // Siempre hay al menos una venta abierta.
    const activa = (estado.ventas.find((v) => v.id === estado.activaId) ?? estado.ventas[0])!
    const ventas: ResumenVenta[] = estado.ventas.map((v) => {
      const total = totalDe(v.lineas)
      return {
        id: v.id,
        numero: v.numero,
        total,
        piezas: v.lineas.reduce((s, l) => s + l.cantidad, 0),
        falta: v.pagos.length > 0 ? Math.max(0, total - abonado(v.pagos)) : null,
      }
    })
    const lineasDeOtras = estado.ventas.filter((v) => v.id !== activa.id).flatMap((v) => v.lineas)

    return {
      tipoCliente: activa.tipoCliente,
      lineas: activa.lineas,
      total: totalDe(activa.lineas),
      pagos: activa.pagos,
      cambio: activa.cambio,
      cambiarTipoCliente: (tipoCliente) =>
        sobreActiva((v) => ({
          ...v,
          tipoCliente,
          lineas: recalcularPorTipoCliente(v.lineas, tipoCliente, (pid) => porId.get(pid)),
        })),
      agregarProducto: (producto, opciones) =>
        // Una venta con pagos está bloqueada: sus productos no cambian.
        sobreActiva((v) =>
          v.pagos.length > 0 ? v : { ...v, lineas: agregar(v.lineas, producto, v.tipoCliente, opciones) },
        ),
      cambiarCantidadLinea: (indice, cantidad) =>
        sobreActiva((v) => (v.pagos.length > 0 ? v : { ...v, lineas: cambiarCantidad(v.lineas, indice, cantidad) })),
      quitarLinea: (indice) =>
        sobreActiva((v) => (v.pagos.length > 0 ? v : { ...v, lineas: quitar(v.lineas, indice) })),
      vaciar: () => sobreActiva((v) => ({ ...v, tipoCliente: 'general', lineas: [], pagos: [], cambio: 0 })),
      guardarCobro: (pagos, cambio) => sobreActiva((v) => ({ ...v, pagos, cambio })),
      terminarActiva: () =>
        setEstado((e) => {
          if (e.ventas.length === 1) {
            const v = ventaNueva(1)
            return { ventas: [v], activaId: v.id }
          }
          const i = e.ventas.findIndex((v) => v.id === e.activaId)
          const resto = e.ventas.filter((v) => v.id !== e.activaId)
          return { ventas: resto, activaId: resto[Math.max(0, i - 1)]!.id }
        }),

      ventas,
      activaId: activa.id,
      lineasDeOtras,
      hayVentaCobrandose: estado.ventas.some((v) => v.pagos.length > 0),
      piezasAbiertas: estado.ventas.reduce((s, v) => s + v.lineas.reduce((n, l) => n + l.cantidad, 0), 0),
      nuevaVenta: () => {
        if (estado.ventas.length >= MAXIMO_VENTAS) return false
        const v = ventaNueva(numeroLibre(estado.ventas))
        setEstado((e) => ({ ventas: [...e.ventas, v], activaId: v.id }))
        return true
      },
      activarVenta: (ventaId) =>
        setEstado((e) => (e.ventas.some((v) => v.id === ventaId) ? { ...e, activaId: ventaId } : e)),
      cerrarVenta: (ventaId) =>
        setEstado((e) => {
          if (e.ventas.length === 1) {
            const v = ventaNueva(1)
            return { ventas: [v], activaId: v.id }
          }
          const i = e.ventas.findIndex((v) => v.id === ventaId)
          const resto = e.ventas.filter((v) => v.id !== ventaId)
          const activaId = e.activaId === ventaId ? resto[Math.max(0, i - 1)]!.id : e.activaId
          return { ventas: resto, activaId }
        }),
    }
  }, [estado, porId, sobreActiva])

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

export function useVentaEnCurso(): VentaEnCurso {
  const valor = useContext(Contexto)
  if (!valor) throw new Error('useVentaEnCurso fuera de ProveedorVentaEnCurso')
  return valor
}
