import { useState } from 'react'
import type { Caja } from '../lib/dominio/tipos'
import { momentoCorto } from '../lib/formato'
import { useSincronizacion } from '../lib/hooks/sincronizacion'
import { enviarReporte } from '../lib/sincronizacion/reporte'
import { Modal } from './Modal'
import { botonPrimario, botonSecundario, mensajeError, mensajeExito } from './estilos'

/**
 * Parte baja de «Último corte»: el reporte por correo. La hoja lo manda sola
 * a su cuenta dueña al recibir el corte; aquí se ve si ya salió y se puede
 * reenviar (con confirmación) o volver a intentar si falló.
 */
export function ReporteCorte({ caja }: { caja: Caja }) {
  const { vinculacion } = useSincronizacion()
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [enviado, setEnviado] = useState(false)

  if (vinculacion === undefined) return null

  async function enviar() {
    setConfirmando(false)
    setError(null)
    setEnviando(true)
    try {
      await enviarReporte(caja.id)
      setEnviado(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo enviar el reporte')
    } finally {
      setEnviando(false)
    }
  }

  const reporte = caja.reporte
  let estado: string
  let boton: { texto: string; accion: () => void; principal: boolean } | null = null

  if (vinculacion === null) {
    estado = 'Para recibir el reporte por correo, vincula la tablet con la hoja.'
  } else if (caja.sincronizada === 0) {
    estado = 'El reporte se enviará por correo en cuanto el corte llegue a la hoja.'
  } else if (reporte?.estado === 'enviado') {
    estado = `Reporte enviado ${momentoCorto(reporte.en)}`
    boton = { texto: 'Reenviar', accion: () => setConfirmando(true), principal: false }
  } else if (reporte?.estado === 'pendiente') {
    estado = 'El reporte se enviará por correo en cuanto lleguen a la hoja todas las ventas del corte.'
    boton = { texto: 'Enviar reporte', accion: () => void enviar(), principal: false }
  } else if (reporte?.estado === 'error') {
    estado = `No se pudo enviar el reporte: ${reporte.mensaje}`
    boton = { texto: 'Enviar reporte', accion: () => void enviar(), principal: true }
  } else {
    estado = 'El reporte de este corte no se ha enviado.'
    boton = { texto: 'Enviar reporte', accion: () => void enviar(), principal: true }
  }

  return (
    <div className="mt-4 border-t border-linea pt-4" data-testid="reporte-corte">
      <p
        className={reporte?.estado === 'error' && caja.sincronizada === 1 ? mensajeError : 'text-sm text-barro'}
        data-testid="reporte-estado"
      >
        {estado}
      </p>
      {boton && (
        <button
          type="button"
          onClick={boton.accion}
          disabled={enviando}
          className={`${boton.principal ? botonPrimario : botonSecundario} mt-3 w-full`}
        >
          {enviando ? 'Enviando…' : boton.texto}
        </button>
      )}
      {error && (
        <p className={`mt-3 ${mensajeError}`} role="alert" data-testid="reporte-error">
          {error}
        </p>
      )}

      {confirmando && reporte?.estado === 'enviado' && (
        <Modal titulo="¿Reenviar el reporte?" onCerrar={() => setConfirmando(false)}>
          <p className="mb-5 text-sm text-barro">
            Se mandará otra vez a la cuenta dueña de la hoja. El anterior se envió {momentoCorto(reporte.en)}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className={botonSecundario} onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
            <button type="button" className={botonPrimario} onClick={() => void enviar()}>
              Reenviar
            </button>
          </div>
        </Modal>
      )}

      {enviado && (
        <Modal titulo="Correo enviado exitosamente" onCerrar={() => setEnviado(false)}>
          <p className={`mb-5 ${mensajeExito}`}>El reporte del corte se envió a la cuenta dueña de la hoja.</p>
          <button type="button" className={`${botonPrimario} w-full`} onClick={() => setEnviado(false)}>
            Aceptar
          </button>
        </Modal>
      )}
    </div>
  )
}
