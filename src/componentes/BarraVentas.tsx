import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatear } from '../lib/dominio/dinero'
import { MAXIMO_VENTAS, useVentaEnCurso, type ResumenVenta } from '../lib/hooks/ventaEnCurso'
import { Modal } from './Modal'
import { botonPrimario, botonSecundario } from './estilos'

/**
 * Pestañas de las ventas abiertas (como las de Chrome): cada venta tiene su
 * carrito y su cobro, y se cambia de una a otra con un toque. El catálogo es
 * el mismo y agrega a la venta activa.
 */
export function BarraVentas() {
  const venta = useVentaEnCurso()
  const navegar = useNavigate()
  const [cerrando, setCerrando] = useState<ResumenVenta | null>(null)

  const hayVarias = venta.ventas.length > 1
  const lleno = venta.ventas.length >= MAXIMO_VENTAS

  function irA(r: ResumenVenta) {
    venta.activarVenta(r.id)
    // Una venta con pagos solo se ve en su pantalla de cobro.
    navegar(r.falta !== null ? '/cobrar' : '/')
  }

  function pedirCerrar(r: ResumenVenta) {
    if (r.piezas === 0 && r.falta === null) cerrar(r)
    else setCerrando(r)
  }

  function cerrar(r: ResumenVenta) {
    const eraLaActiva = r.id === venta.activaId
    venta.cerrarVenta(r.id)
    setCerrando(null)
    if (eraLaActiva) navegar('/')
  }

  function agregar() {
    if (venta.nuevaVenta()) navegar('/')
  }

  return (
    <>
      <div
        role="tablist"
        aria-label="Ventas abiertas"
        className="flex shrink-0 items-end gap-1 overflow-x-auto border-b border-linea bg-manteca px-3 pt-1.5 corto:pt-1"
        data-testid="barra-ventas"
      >
        {venta.ventas.map((r) => {
          const activa = r.id === venta.activaId
          return (
            <div
              key={r.id}
              className={
                'flex shrink-0 items-center rounded-t-lg border border-b-0 ' +
                (activa ? 'border-linea bg-cera' : 'border-transparent bg-manteca hover:bg-linea/50')
              }
            >
              <button
                type="button"
                role="tab"
                aria-selected={activa}
                onClick={() => irA(r)}
                className={
                  'flex items-baseline gap-2 py-1.5 pl-3 text-sm corto:py-1 ' +
                  (hayVarias ? 'pr-1' : 'pr-3') +
                  (activa ? ' font-semibold text-espresso' : ' text-barro')
                }
                data-testid="pestana-venta"
              >
                <span>Venta {r.numero}</span>
                {r.falta !== null ? (
                  <span className="text-xs font-medium text-terracota-700">Cobrando · falta {formatear(r.falta)}</span>
                ) : r.piezas > 0 ? (
                  <span className="text-xs tabular-nums text-barro">{formatear(r.total)}</span>
                ) : null}
              </button>
              {hayVarias && (
                <button
                  type="button"
                  aria-label={`Cerrar Venta ${r.numero}`}
                  onClick={() => pedirCerrar(r)}
                  className="mr-1 flex h-8 w-8 items-center justify-center rounded-md text-barro hover:bg-linea active:bg-linea-fuerte corto:h-7 corto:w-7"
                >
                  ×
                </button>
              )}
            </div>
          )
        })}
        {!lleno && (
          <button
            type="button"
            onClick={agregar}
            aria-label="Abrir otra venta"
            className="mb-0.5 flex h-8 shrink-0 items-center gap-1 rounded-lg px-3 text-sm text-terracota-700 hover:bg-linea/50 active:bg-linea corto:h-7"
          >
            <span aria-hidden="true" className="text-lg leading-none">
              +
            </span>
            Otra venta
          </button>
        )}
      </div>

      {cerrando && (
        <Modal titulo={`¿Cerrar Venta ${cerrando.numero}?`} onCerrar={() => setCerrando(null)}>
          <div className="space-y-3 text-sm">
            <p>
              {cerrando.falta !== null
                ? 'Ya tiene pagos registrados. Si la cierras, se pierden esos pagos y sus productos.'
                : `Tiene ${cerrando.piezas} pieza(s) por ${formatear(cerrando.total)}. Si la cierras, se borran sus productos.`}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button type="button" className={botonSecundario} onClick={() => setCerrando(null)}>
                Cancelar
              </button>
              <button type="button" className={botonPrimario} onClick={() => cerrar(cerrando)}>
                Sí, cerrar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
