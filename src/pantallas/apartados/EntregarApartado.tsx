import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { PanelCobro } from '../../componentes/PanelCobro'
import { tarjeta } from '../../componentes/estilos'
import type { Pago } from '../../lib/dominio/tipos'
import { anticipos, folioApartado, lineaDeEntrega } from '../../lib/dominio/apartados'
import { entregarApartado } from '../../lib/db/apartados.repo'
import { useApartado } from '../../lib/hooks/useCaja'
import { PrecioApartado } from './PrecioApartado'

/**
 * Entrega del pedido: se cobra el saldo con el mismo cobro de las ventas. El
 * anticipo ya dejado entra como un pago «Anticipo» que no se puede quitar.
 */
export default function EntregarApartado() {
  const { id } = useParams()
  const datos = useApartado(id)
  const navegar = useNavigate()
  // Solo los pagos del saldo; el anticipo se agrega aparte y no se quita.
  const [propios, setPropios] = useState<Pago[]>([])
  const [cambio, setCambio] = useState(0)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [terminada, setTerminada] = useState(false)

  if (terminada || datos === undefined) return null
  if (datos === null || datos.apartado.estado !== 'abierto') return <Navigate to="/apartados" replace />

  const { apartado, abonos } = datos
  const dejado = anticipos(abonos)
  const precio = apartado.precioAcordado
  const volver = () => navegar(`/apartados/${apartado.id}`)

  // Sin precio (o con un precio menor a lo dejado) no hay cuánto cobrar: primero se fija.
  if (precio == null || dejado > precio) {
    return (
      <div className="mx-auto h-full max-w-md overflow-y-auto p-4">
        <section className={`${tarjeta} space-y-3`}>
          <h1 className="text-lg font-semibold">
            Entregar {folioApartado(apartado.folio)}
          </h1>
          <PrecioApartado
            apartadoId={apartado.id}
            inicial={precio}
            dejado={dejado}
            aviso={
              precio == null
                ? 'Para cobrar el saldo falta el precio total del pedido.'
                : 'Lo que el cliente dejó es más que el precio: corrige el precio total.'
            }
            onListo={() => undefined}
            onCancelar={volver}
          />
        </section>
      </div>
    )
  }

  const fijos: Pago[] = dejado > 0 ? [{ forma: 'anticipo', monto: dejado }] : []

  async function terminar() {
    setGuardando(true)
    try {
      const venta = await entregarApartado(apartado.id, { pagos: propios, cambio })
      setTerminada(true)
      navegar(`/venta/${venta.id}`, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo entregar el pedido')
      setGuardando(false)
    }
  }

  return (
    <PanelCobro
      lineas={[lineaDeEntrega(apartado, precio)]}
      tipoCliente="general"
      total={precio}
      pagos={[...fijos, ...propios]}
      pagosFijos={fijos.length}
      cambio={cambio}
      onCobro={(pagos, nuevoCambio) => {
        setPropios(pagos.slice(fijos.length))
        setCambio(nuevoCambio)
      }}
      guardando={guardando}
      error={error}
      onTerminar={terminar}
      textoTerminar="Entregar y terminar"
      onVolver={volver}
      textoVolver="Volver al apartado"
      textoVolverConPagos="Volver al apartado"
      textoReabrir={`Se cancelarán los ${propios.length} pago(s) ya registrados del saldo. Después se vuelve a cobrar.`}
      onReabrir={() => {
        setPropios([])
        setCambio(0)
        volver()
      }}
    />
  )
}
