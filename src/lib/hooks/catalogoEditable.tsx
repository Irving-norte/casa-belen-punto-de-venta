import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { db } from '../db/db'
import {
  estaVigente,
  leerCatalogoGuardado,
  leerExistenciasDeHoja,
  leerInventarioGuardado,
  ventasSinSubir,
  type CatalogoGuardado,
  type LecturaGuardada,
} from '../db/hoja.repo'
import { conCantidadesDe } from '../dominio/inventario'
import type { Venta } from '../dominio/tipos'
import { ErrorDeHoja } from '../sincronizacion/cliente'
import { refrescarCatalogo, refrescarInventario } from '../sincronizacion/catalogo'
import type { RenglonDeInventario } from '../sincronizacion/protocolo'

type ErrorDeLectura = { tipo: string; mensaje: string }

/**
 * Lo que la pantalla Catálogo ve de la hoja. Se pinta con la última lectura
 * guardada en la tablet y solo se vuelve a pedir cuando ya envejeció, cuando
 * vuelve el internet o cuando se pide «Actualizar».
 */
export interface EstadoCatalogoEditable {
  cargando: boolean
  /** Por qué no se pudo leer (sin internet, hoja sin vincular, script viejo…). */
  error: ErrorDeLectura | null
  datos: CatalogoGuardado | null
  recargar: () => Promise<void>
  /** Vuelve a pedir el catálogo solo si no hay uno reciente. */
  refrescarSiViejo: () => Promise<void>
  /** Existencias de la tienda según la hoja. */
  inventario: RenglonDeInventario[] | null
  /** Cuándo se leyeron (ms). */
  inventarioLeidoEn: number | null
  /** Ventas que la tablet aún no sube (se restan a las existencias). */
  ventasPendientes: Venta[]
  cargandoInventario: boolean
  errorInventario: ErrorDeLectura | null
  recargarInventario: () => Promise<void>
  refrescarInventarioSiViejo: () => Promise<void>
}

const Contexto = createContext<EstadoCatalogoEditable | null>(null)

/** El estado de un pedido a la hoja: si va en camino y por qué falló el último. */
function useLectura(pedir: () => Promise<void>, guardada: () => Promise<LecturaGuardada | undefined>) {
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<ErrorDeLectura | null>(null)
  const vuelta = useRef(0)

  const recargar = useCallback(async () => {
    const esta = ++vuelta.current
    setCargando(true)
    try {
      await pedir()
      if (esta === vuelta.current) setError(null)
    } catch (e) {
      if (esta !== vuelta.current) return
      setError(
        e instanceof ErrorDeHoja
          ? { tipo: e.tipo, mensaje: e.message }
          : { tipo: 'interno', mensaje: e instanceof Error ? e.message : 'No se pudo leer la hoja' },
      )
    } finally {
      if (esta === vuelta.current) setCargando(false)
    }
  }, [pedir])

  const siViejo = useCallback(async () => {
    if (!estaVigente(await guardada())) await recargar()
  }, [guardada, recargar])

  return { cargando, error, recargar, siViejo }
}

/** Todo de una sola lectura: así una venta recién subida no se resta dos veces ni deja de restarse. */
function leerExistencias() {
  return db.transaction('r', db.meta, db.ventas, async () => {
    const [guardado, sincronizadas, ventas] = await Promise.all([
      leerInventarioGuardado(),
      leerExistenciasDeHoja(),
      ventasSinSubir(),
    ])
    return { guardado, sincronizadas, ventas }
  })
}

const SIN_VENTAS: Venta[] = []

export function ProveedorCatalogoEditable({ children }: { children: ReactNode }) {
  const datos = useLiveQuery(async () => (await leerCatalogoGuardado()) ?? null, []) ?? null
  const leido = useLiveQuery(leerExistencias, [])
  const catalogo = useLectura(refrescarCatalogo, leerCatalogoGuardado)
  const existencias = useLectura(refrescarInventario, leerInventarioGuardado)

  const recargar = catalogo.recargar
  useEffect(() => {
    const alVolverElInternet = () => void recargar()
    window.addEventListener('online', alVolverElInternet)
    return () => window.removeEventListener('online', alVolverElInternet)
  }, [recargar])

  const inventario = useMemo(() => {
    const guardado = leido?.guardado
    if (!guardado) return null
    const s = leido.sincronizadas
    return s && (s.recibidoEn ?? 0) > guardado.pedidoEn
      ? conCantidadesDe(guardado.inventario, s.existencias)
      : guardado.inventario
  }, [leido])

  return (
    <Contexto.Provider
      value={{
        cargando: catalogo.cargando,
        error: catalogo.error,
        datos,
        recargar: catalogo.recargar,
        refrescarSiViejo: catalogo.siViejo,
        inventario,
        inventarioLeidoEn: leido?.guardado?.pedidoEn ?? null,
        ventasPendientes: leido?.ventas ?? SIN_VENTAS,
        cargandoInventario: existencias.cargando,
        errorInventario: existencias.error,
        recargarInventario: existencias.recargar,
        refrescarInventarioSiViejo: existencias.siViejo,
      }}
    >
      {children}
    </Contexto.Provider>
  )
}

export function useCatalogoEditable(): EstadoCatalogoEditable {
  const valor = useContext(Contexto)
  if (!valor) throw new Error('useCatalogoEditable fuera de ProveedorCatalogoEditable')
  return valor
}
