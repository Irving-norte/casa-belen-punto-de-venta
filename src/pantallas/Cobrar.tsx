import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { PanelCobro } from '../componentes/PanelCobro'
import { guardarVenta } from '../lib/db/caja.repo'
import { useVentaEnCurso } from '../lib/hooks/ventaEnCurso'

export default function Cobrar() {
  const venta = useVentaEnCurso()
  const navegar = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [terminada, setTerminada] = useState(false)

  // La navegación al ticket es una transición (baja prioridad) y vaciar el
  // carrito es inmediato: sin esto, el carrito vacío redirigiría a "/"
  // antes de llegar al ticket.
  if (terminada) return null
  // Si el carrito está vacío no hay nada que cobrar aquí.
  if (venta.lineas.length === 0) return <Navigate to="/" replace />

  async function terminar() {
    setGuardando(true)
    try {
      const guardada = await guardarVenta({
        tipoCliente: venta.tipoCliente,
        lineas: venta.lineas,
        pagos: venta.pagos,
        cambio: venta.cambio,
      })
      setTerminada(true)
      navegar(`/venta/${guardada.id}`, { replace: true })
      venta.terminarActiva()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la venta')
      setGuardando(false)
    }
  }

  // Los pagos viven en la venta (no en esta pantalla): al cambiar de pestaña o
  // recargar no se pierden.
  return (
    <PanelCobro
      lineas={venta.lineas}
      tipoCliente={venta.tipoCliente}
      total={venta.total}
      pagos={venta.pagos}
      cambio={venta.cambio}
      onCobro={venta.guardarCobro}
      guardando={guardando}
      error={error}
      onTerminar={terminar}
      onVolver={() => navegar('/')}
      onReabrir={() => {
        venta.guardarCobro([], 0)
        navegar('/')
      }}
    />
  )
}
