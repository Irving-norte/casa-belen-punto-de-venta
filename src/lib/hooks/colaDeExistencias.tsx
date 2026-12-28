import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { leerCola } from '../db/cola.repo'
import { textoDeCambio, type Captura } from '../dominio/colaDeExistencias'
import { enviarCola } from '../sincronizacion/enviarCola'
import { useSincronizacion } from './sincronizacion'

export interface ColaDeExistencias {
  /** Por mandar a la hoja vinculada. */
  enCola: Captura[]
  /** No se guardaron: esperan «Reintentar», «Volver a contar» o «Descartar». */
  rechazadas: Captura[]
  /** Por qué todavía no sale lo que está en cola. */
  espera: string | null
  /** La última confirmación de la hoja; `n` cambia con cada una. */
  guardado: { n: number; texto: string } | null
}

const Contexto = createContext<ColaDeExistencias | null>(null)

/** Cuánto se espera antes de reintentar, cada vez un poco más. */
const REINTENTOS_MS = [3_000, 5_000, 10_000, 30_000, 60_000]
const SIN_CAPTURAS: Captura[] = []

function resumen(guardadas: Captura[]): string {
  const [primera] = guardadas
  if (guardadas.some((c) => c.clave !== primera!.clave)) {
    return `Guardado en la hoja: ${guardadas.length} cambios.`
  }
  return `Guardado en la hoja: ${primera!.titulo} · ${guardadas.map(textoDeCambio).join(' · ')}`
}

/** Manda la cola de Existencias aunque ya no se esté en Catálogo. */
export function ProveedorColaDeExistencias({ children }: { children: ReactNode }) {
  const { vinculacion, enLinea, pendientes } = useSincronizacion()
  const cola = useLiveQuery(leerCola, []) ?? SIN_CAPTURAS
  const [espera, setEspera] = useState<string | null>(null)
  const [guardado, setGuardado] = useState<ColaDeExistencias['guardado']>(null)

  const url = vinculacion?.url
  const enCola = useMemo(() => cola.filter((c) => c.url === url && !c.rechazo), [cola, url])
  const rechazadas = useMemo(() => cola.filter((c) => c.url === url && c.rechazo), [cola, url])
  const porMandar = enCola.map((c) => c.id).join()

  // Se manda al capturar, al volver el internet o la app, al subir las ventas y, si falla, cada tanto.
  useEffect(() => {
    if (!porMandar || !enLinea) return
    let cancelado = false
    let reloj: ReturnType<typeof setTimeout> | undefined
    let fallos = 0
    const mandar = async () => {
      clearTimeout(reloj)
      const r = await enviarCola()
      // La confirmación se avisa aunque este efecto ya no esté: al guardar cambia la cola.
      if (r.guardadas.length) setGuardado((g) => ({ n: (g?.n ?? 0) + 1, texto: resumen(r.guardadas) }))
      if (cancelado) return
      setEspera(r.espera)
      if (r.espera) reloj = setTimeout(() => void mandar(), REINTENTOS_MS[Math.min(fallos++, REINTENTOS_MS.length - 1)])
      // Algo se capturó justo cuando el envío anterior terminaba.
      else if ((await leerCola()).some((c) => c.url === url && !c.rechazo) && !cancelado) void mandar()
    }
    const alVolver = () => {
      if (document.visibilityState === 'visible') void mandar()
    }
    void mandar()
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      cancelado = true
      clearTimeout(reloj)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [porMandar, enLinea, url, pendientes.ventas])

  const valor = useMemo<ColaDeExistencias>(
    () => ({ enCola, rechazadas, espera: !enCola.length ? null : enLinea ? espera : 'Sin internet.', guardado }),
    [enCola, rechazadas, espera, enLinea, guardado],
  )
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

export function useColaDeExistencias(): ColaDeExistencias {
  const valor = useContext(Contexto)
  if (!valor) throw new Error('useColaDeExistencias fuera de ProveedorColaDeExistencias')
  return valor
}
