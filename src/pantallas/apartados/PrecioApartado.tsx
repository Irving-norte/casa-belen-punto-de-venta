import { useState } from 'react'
import { TecladoMonto, textoACentavos } from '../../componentes/TecladoMonto'
import { botonPrimario, botonSecundario, textoError } from '../../componentes/estilos'
import { formatear } from '../../lib/dominio/dinero'
import { fijarPrecio } from '../../lib/db/apartados.repo'

/** Captura (o corrige) el precio total acordado del pedido. No puede ser menor a lo que el cliente ya dejó. */
export function PrecioApartado({
  apartadoId,
  inicial,
  dejado,
  aviso,
  onListo,
  onCancelar,
}: {
  apartadoId: string
  inicial?: number
  dejado: number
  aviso?: string
  onListo: () => void
  onCancelar: () => void
}) {
  const [valor, setValor] = useState(inicial ? String(inicial / 100) : '')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const centavos = textoACentavos(valor)
  const pocoPrecio = centavos != null && centavos < dejado

  async function guardar() {
    if (centavos == null) return
    setGuardando(true)
    try {
      await fijarPrecio(apartadoId, centavos)
      onListo()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el precio')
      setGuardando(false)
    }
  }

  return (
    <div className="space-y-3">
      {aviso && <p className="text-sm text-barro">{aviso}</p>}
      <p className="text-sm text-barro">El cliente ya dejó {formatear(dejado)}.</p>
      <TecladoMonto
        valor={valor}
        onChange={(v) => {
          setValor(v)
          setError(null)
        }}
        etiqueta="Precio total del pedido"
      />
      {pocoPrecio && (
        <p className={textoError} role="alert">
          El precio no puede ser menor a lo que el cliente ya dejó.
        </p>
      )}
      {error && (
        <p className={textoError} role="alert">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={botonSecundario} onClick={onCancelar}>
          Cancelar
        </button>
        <button
          type="button"
          className={botonPrimario}
          disabled={centavos == null || centavos <= 0 || pocoPrecio || guardando}
          onClick={guardar}
          data-testid="precio-guardar"
        >
          Guardar precio
        </button>
      </div>
    </div>
  )
}
