import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ErrorDeHoja } from '../sincronizacion/cliente'
import { leerCatalogoEditable, leerInventario, type CatalogoEditable } from '../sincronizacion/catalogo'
import type { ProductoDeHoja, RenglonDeInventario } from '../sincronizacion/protocolo'

/**
 * Lo que la pantalla Catálogo ve de la hoja: se lee al entrar (con internet)
 * y se actualiza con lo que regresa cada guardado. No se guarda en la tablet.
 */
export interface EstadoCatalogoEditable {
  cargando: boolean
  /** Por qué no se pudo leer (sin internet, hoja sin vincular, script viejo…). */
  error: { tipo: string; mensaje: string } | null
  datos: CatalogoEditable | null
  recargar: () => Promise<void>
  /** Reemplaza los productos con lo que contestó la hoja al guardar. */
  actualizarProductos: (productos: ProductoDeHoja[]) => void
  /** Existencias de la tienda según la hoja (se leen al abrir esa pestaña). */
  inventario: RenglonDeInventario[] | null
  cargandoInventario: boolean
  errorInventario: { tipo: string; mensaje: string } | null
  recargarInventario: () => Promise<void>
  /** Reemplaza el inventario con lo que contestó la hoja al registrar. */
  actualizarInventario: (inventario: RenglonDeInventario[]) => void
}

const Contexto = createContext<EstadoCatalogoEditable | null>(null)

export function ProveedorCatalogoEditable({ children }: { children: ReactNode }) {
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<EstadoCatalogoEditable['error']>(null)
  const [datos, setDatos] = useState<CatalogoEditable | null>(null)
  const vuelta = useRef(0)
  const [inventario, setInventario] = useState<RenglonDeInventario[] | null>(null)
  const [cargandoInventario, setCargandoInventario] = useState(false)
  const [errorInventario, setErrorInventario] = useState<EstadoCatalogoEditable['error']>(null)
  const vueltaInventario = useRef(0)

  const recargar = useCallback(async () => {
    const esta = ++vuelta.current
    setCargando(true)
    try {
      const nuevos = await leerCatalogoEditable()
      if (esta !== vuelta.current) return
      setDatos(nuevos)
      setError(null)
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
  }, [])

  useEffect(() => {
    void recargar()
    const alVolverElInternet = () => void recargar()
    window.addEventListener('online', alVolverElInternet)
    return () => {
      vuelta.current++
      window.removeEventListener('online', alVolverElInternet)
    }
  }, [recargar])

  const actualizarProductos = useCallback((productos: ProductoDeHoja[]) => {
    setDatos((d) => (d ? { ...d, productos, leidoEn: Date.now() } : d))
  }, [])

  const recargarInventario = useCallback(async () => {
    const esta = ++vueltaInventario.current
    setCargandoInventario(true)
    try {
      const nuevo = await leerInventario()
      if (esta !== vueltaInventario.current) return
      setInventario(nuevo)
      setErrorInventario(null)
    } catch (e) {
      if (esta !== vueltaInventario.current) return
      setErrorInventario(
        e instanceof ErrorDeHoja
          ? { tipo: e.tipo, mensaje: e.message }
          : { tipo: 'interno', mensaje: e instanceof Error ? e.message : 'No se pudo leer la hoja' },
      )
    } finally {
      if (esta === vueltaInventario.current) setCargandoInventario(false)
    }
  }, [])

  const actualizarInventario = useCallback((nuevo: RenglonDeInventario[]) => {
    vueltaInventario.current++
    setInventario(nuevo)
    setErrorInventario(null)
    setCargandoInventario(false)
  }, [])

  return (
    <Contexto.Provider
      value={{
        cargando,
        error,
        datos,
        recargar,
        actualizarProductos,
        inventario,
        cargandoInventario,
        errorInventario,
        recargarInventario,
        actualizarInventario,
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
