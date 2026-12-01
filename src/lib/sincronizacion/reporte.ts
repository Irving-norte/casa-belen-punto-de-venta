import type { EstadoReporte } from '../dominio/tipos'
import { guardarReporte, leerVinculacion } from '../db/hoja.repo'
import { ErrorDeHoja, llamarHoja } from './cliente'
import { validarEstadoReporte } from './validar'

const SIN_CONEXION = 'Sin conexión: conéctate a internet y vuelve a intentar'

/**
 * Pide a la hoja que mande (otra vez) el reporte del corte de una caja a la
 * cuenta dueña de la hoja. La hoja lo manda sola al recibir el corte; esto
 * es para reenviarlo o reintentar si falló. Lanza ErrorDeHoja con el
 * mensaje para el vendedor.
 */
export async function enviarReporte(cajaId: string): Promise<Extract<EstadoReporte, { estado: 'enviado' }>> {
  const vinculacion = await leerVinculacion()
  if (!vinculacion) throw new ErrorDeHoja('respuesta', 'Vincula la tablet con la hoja para enviar el reporte')
  if (!navigator.onLine) throw new ErrorDeHoja('sin-conexion', SIN_CONEXION)

  let respuesta
  try {
    respuesta = await llamarHoja(vinculacion, 'reporte', { cajaId })
  } catch (e) {
    if (!(e instanceof ErrorDeHoja)) throw e
    if (e.tipo === 'sin-conexion') throw new ErrorDeHoja('sin-conexion', SIN_CONEXION)
    // Un script de antes del reporte por correo no conoce la acción.
    if (e.tipo === 'datos' && e.message.startsWith('Acción desconocida')) {
      throw new ErrorDeHoja('version', 'Actualiza el script de la hoja para enviar reportes por correo')
    }
    throw e
  }
  const reporte = validarEstadoReporte(respuesta.reporte)
  if (reporte?.estado !== 'enviado') throw new ErrorDeHoja('respuesta', 'La hoja no confirmó el envío del reporte')
  await guardarReporte(cajaId, reporte)
  return reporte
}
