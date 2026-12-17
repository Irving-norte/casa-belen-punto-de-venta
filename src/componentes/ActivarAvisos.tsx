import { useState } from 'react'
import { pedirPermisoAvisos } from '../lib/avisos/notificaciones'
import { usePermisoAvisos } from '../lib/hooks/avisosApartados'
import { botonPrimario, mensajeNeutro } from './estilos'

/**
 * Invita a activar las notificaciones de la tablet. Solo aparece mientras falta
 * el permiso: Android lo pide una vez y con un toque. Con el permiso bloqueado
 * explica dónde se vuelve a activar (solo si `avisarBloqueo`).
 */
export function ActivarAvisos({
  alActivar,
  avisarBloqueo = false,
  className = '',
}: {
  alActivar?: () => void
  avisarBloqueo?: boolean
  className?: string
}) {
  const permiso = usePermisoAvisos()
  const [pidiendo, setPidiendo] = useState(false)

  if (permiso === 'bloqueado' && avisarBloqueo) {
    return (
      <p className={`${mensajeNeutro} ${className}`} data-testid="avisos-bloqueados">
        Las notificaciones de esta app están bloqueadas, por eso la tablet no avisa las entregas. Actívalas en Ajustes de
        Android → Apps → esta app → Notificaciones.
      </p>
    )
  }
  if (permiso !== 'pendiente') return null

  async function activar() {
    setPidiendo(true)
    const resultado = await pedirPermisoAvisos()
    setPidiendo(false)
    if (resultado === 'concedido') alActivar?.()
  }

  return (
    <div
      className={`flex items-center gap-3 rounded-xl border border-linea bg-manteca/60 px-3 py-2 corto:py-1.5 ${className}`}
      data-testid="activar-avisos"
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-terracota-600" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" />
        <path d="M10 20a2 2 0 0 0 4 0" />
      </svg>
      <p className="min-w-0 flex-1 text-sm">
        <span className="block font-semibold">Que la tablet te avise de las entregas</span>
        <span className="block text-barro corto:hidden">Una notificación por apartado, con su título y los días que faltan.</span>
      </p>
      <button type="button" onClick={() => void activar()} disabled={pidiendo} className={`${botonPrimario} shrink-0 py-2.5 min-h-11`} data-testid="activar-avisos-boton">
        Activar avisos
      </button>
    </div>
  )
}
