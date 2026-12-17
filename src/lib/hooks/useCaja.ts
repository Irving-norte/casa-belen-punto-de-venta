import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { apartadosDeCaja, cajaAbierta } from '../db/caja.repo'

/**
 * `undefined` mientras carga, `null` si no hay caja abierta.
 * Se actualiza solo cuando cambia la base local.
 */
export function useCajaAbierta() {
  return useLiveQuery(async () => (await cajaAbierta()) ?? null, [])
}

export function useVentasDeCaja(cajaId: string | undefined) {
  return useLiveQuery(
    async () =>
      cajaId ? (await db.ventas.where('cajaId').equals(cajaId).sortBy('creadaEn')).reverse() : [],
    [cajaId],
  )
}

export function useGastosDeCaja(cajaId: string | undefined) {
  return useLiveQuery(
    async () =>
      cajaId ? (await db.gastos.where('cajaId').equals(cajaId).sortBy('creadoEn')).reverse() : [],
    [cajaId],
  )
}

export function useVenta(id: string | undefined) {
  return useLiveQuery(async () => (id ? ((await db.ventas.get(id)) ?? null) : null), [id])
}

export function useUltimaCajaCerrada() {
  return useLiveQuery(async () => {
    const cajas = await db.cajas.orderBy('abiertaEn').reverse().toArray()
    return cajas.find((c) => c.cerradaEn != null) ?? null
  }, [])
}

export function useApartados() {
  return useLiveQuery(async () => (await db.apartados.orderBy('folio').reverse().toArray()) ?? [], [])
}

/** Un apartado con todos sus abonos (el primero es el anticipo). `null` si no existe. */
export function useApartado(id: string | undefined) {
  return useLiveQuery(async () => {
    if (!id) return null
    const apartado = await db.apartados.get(id)
    if (!apartado) return null
    const abonos = (await db.abonos.where('apartadoId').equals(id).sortBy('creadoEn')) ?? []
    return { apartado, abonos }
  }, [id])
}

/** Lo de los apartados que entra al corte de la caja (para mostrarlo antes de cerrar). */
export function useApartadosDelCorte(cajaId: string | undefined) {
  return useLiveQuery(async () => (cajaId ? await apartadosDeCaja(cajaId) : undefined), [cajaId])
}

/** Cuánto ha dejado el cliente en cada apartado (por ID de apartado). */
export function useAnticiposPorApartado() {
  return useLiveQuery(async () => {
    const porApartado = new Map<string, number>()
    await db.abonos.each((a) => porApartado.set(a.apartadoId, (porApartado.get(a.apartadoId) ?? 0) + a.monto))
    return porApartado
  }, [])
}

/**
 * Cambia cuando empieza un día nuevo (medianoche, o al volver a la app si la
 * tablet estuvo dormida): sirve para recalcular lo que depende de «hoy» en una
 * app que se queda abierta de un día para otro.
 */
export function useDiaActual(): string {
  const [dia, setDia] = useState(() => new Date().toDateString())
  useEffect(() => {
    const revisar = () => setDia(new Date().toDateString())
    let temporizador: ReturnType<typeof setTimeout>
    const programar = () => {
      const manana = new Date()
      manana.setHours(24, 0, 1, 0)
      temporizador = setTimeout(() => {
        revisar()
        programar()
      }, manana.getTime() - Date.now())
    }
    programar()
    const alVolver = () => document.visibilityState === 'visible' && revisar()
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('focus', revisar)
    window.addEventListener('pageshow', revisar)
    return () => {
      clearTimeout(temporizador)
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('focus', revisar)
      window.removeEventListener('pageshow', revisar)
    }
  }, [])
  return dia
}
