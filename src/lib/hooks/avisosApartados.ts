import { useEffect, useState, useSyncExternalStore } from 'react'
import { msAFecha } from '../dominio/apartados'
import { alCambiarPermiso, permisoAvisos, recordarEntregasDeHoy, retirarAvisosCerrados } from '../avisos/notificaciones'
import { useApartados } from './useCaja'

export function usePermisoAvisos() {
  return useSyncExternalStore(alCambiarPermiso, permisoAvisos)
}

/** El día de hoy, que se actualiza al pasar la medianoche o al volver a la app. */
function useHoy(): string {
  const [hoy, setHoy] = useState(() => msAFecha(Date.now()))
  useEffect(() => {
    const revisar = () => setHoy(msAFecha(Date.now()))
    const id = window.setInterval(revisar, 5 * 60_000)
    const alVolver = () => document.visibilityState === 'visible' && revisar()
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [])
  return hoy
}

/**
 * Se monta una vez en la app: al abrirla cada día manda los recordatorios de
 * entregas próximas y quita de la tablet los avisos de apartados ya entregados o cancelados.
 */
export function useAvisosDeApartados(): void {
  const apartados = useApartados()
  const permiso = usePermisoAvisos()
  const hoy = useHoy()

  useEffect(() => {
    if (permiso !== 'concedido' || !apartados) return
    void recordarEntregasDeHoy(apartados)
    void retirarAvisosCerrados(new Set(apartados.filter((a) => a.estado !== 'abierto').map((a) => a.id)))
  }, [apartados, permiso, hoy])
}
