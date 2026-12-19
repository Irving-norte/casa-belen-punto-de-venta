import { useRef, useState } from 'react'
import { TecladoCantidad, textoACantidad } from '../../componentes/TecladoCantidad'
import { botonPrimario, botonSecundario, campoTexto, mensajeError, opcion } from '../../componentes/estilos'
import { textoDeCantidad, tituloDeRenglon, vistaPrevia, type RenglonMostrado } from '../../lib/dominio/inventario'
import { ErrorDeHoja } from '../../lib/sincronizacion/cliente'
import { registrarExistencias } from '../../lib/sincronizacion/catalogo'
import { contarPendientes } from '../../lib/db/hoja.repo'
import { sincronizar } from '../../lib/sincronizacion/sincronizar'

type Modo = 'entrada' | 'conteo'

/** Mínimo tal como se escribe: vacío = sin mínimo (null); inválido = undefined. */
function minimoDeTexto(t: string): number | null | undefined {
  const x = t.trim().replace(',', '.')
  if (x === '') return null
  return /^\d+(\.\d+)?$/.test(x) ? Number(x) : undefined
}

const aTexto = (n: number | null) => (n === null ? '' : String(n))

/**
 * Hoja inferior para sumar lo que llegó, contar lo que hay o cambiar el
 * Mínimo de un renglón de Existencias. Se guarda directo en la hoja.
 */
export default function AjustarExistencia({
  renglon,
  onCerrar,
  onGuardado,
  guiado,
}: {
  renglon: RenglonMostrado
  onCerrar: () => void
  onGuardado: (resumen: string) => void
  /** Modo «Contar ahora»: solo conteo, con «Saltar» y el avance (3 de 40). */
  guiado?: { posicion: number; total: number; onSaltar: () => void }
}) {
  const sinContar = renglon.disponible === null
  const [modo, setModo] = useState<Modo>(sinContar || guiado ? 'conteo' : 'entrada')
  const [cantidad, setCantidad] = useState('')
  const [minimo, setMinimo] = useState(aTexto(renglon.minimo))
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // El mismo ID en cada reintento: si la respuesta se pierde, la hoja no duplica el movimiento.
  const idOperacion = useRef(crypto.randomUUID())

  const piezas = renglon.unidad === 'pieza' || !renglon.unidad
  const numero = textoACantidad(cantidad)
  const minimoNuevo = minimoDeTexto(minimo)
  // Contra el que había al abrir: si la hoja se relee mientras tanto, no se reescribe el viejo.
  const minimoAlAbrir = useRef(renglon.minimo)
  const cambioElMinimo = minimoNuevo !== undefined && minimoNuevo !== minimoAlAbrir.current
  const cantidadValida = numero !== null && (modo === 'conteo' ? numero >= 0 : numero > 0)
  const hayCantidad = cantidad !== ''
  const puedeGuardar = (cantidadValida || (!hayCantidad && cambioElMinimo)) && minimoNuevo !== undefined && !guardando
  const previa = cantidadValida ? vistaPrevia(modo, renglon.disponible, numero!, renglon.unidad) : null

  const etiquetaGuardar = !hayCantidad
    ? 'Guardar mínimo'
    : guiado
      ? 'Guardar y seguir'
      : modo === 'entrada'
        ? 'Guardar entrada'
        : 'Guardar conteo'

  async function guardar() {
    if (!puedeGuardar || minimoNuevo === undefined) return
    setGuardando(true)
    setError(null)
    try {
      if (hayCantidad && modo === 'conteo') {
        // El conteo se compara contra lo que dice la hoja: primero tiene que tener las ventas de la tablet.
        let pendientes = (await contarPendientes()).ventas
        if (pendientes > 0) {
          await sincronizar()
          pendientes = (await contarPendientes()).ventas
        }
        if (pendientes > 0) {
          throw new Error(
            `Hay ${pendientes} ${pendientes === 1 ? 'venta' : 'ventas'} por subir a la hoja. Espera a que diga «al día» y vuelve a contar.`,
          )
        }
      }
      const r = await registrarExistencias({
        ...(hayCantidad
          ? { operaciones: [{ id: idOperacion.current, clave: renglon.clave, tipo: modo, cantidad: numero!, ...(nota.trim() ? { nota: nota.trim() } : {}) }] }
          : {}),
        ...(cambioElMinimo ? { minimos: [{ clave: renglon.clave, minimo: minimoNuevo }] } : {}),
      })
      const rechazo = r.rechazados[0]
      if (rechazo) {
        setError(`La hoja no lo registró: ${rechazo.motivo}`)
        return
      }
      const partes: string[] = []
      if (hayCantidad) {
        partes.push(
          modo === 'entrada'
            ? `+${textoDeCantidad(numero!, renglon.unidad)}`
            : `conteo ${textoDeCantidad(numero!, renglon.unidad)}`,
        )
      }
      if (cambioElMinimo) partes.push(minimoNuevo === null ? 'sin mínimo' : `mínimo ${minimoNuevo}`)
      onGuardado(`Guardado en la hoja: ${tituloDeRenglon(renglon)} · ${partes.join(' · ')}`)
    } catch (e) {
      setError(
        e instanceof ErrorDeHoja
          ? e.tipo === 'sin-conexion'
            ? 'Sin internet: no se guardó nada. Intenta cuando vuelva la conexión.'
            : e.message
          : e instanceof Error
            ? e.message
            : 'No se pudo guardar en la hoja',
      )
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-espresso/40" onClick={onCerrar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${guiado ? 'Contar' : 'Ajustar'} ${tituloDeRenglon(renglon)}`}
        className="max-h-full w-full max-w-[720px] overflow-y-auto rounded-t-2xl bg-cera p-4 shadow-xl corto:p-3"
        onClick={(e) => e.stopPropagation()}
        data-testid="hoja-ajustar"
      >
        <div className="mb-3 flex items-start justify-between gap-4 corto:mb-2">
          <div className="min-w-0">
            {guiado && (
              <p className="text-xs font-semibold uppercase tracking-wide text-terracota-700" data-testid="contar-avance">
                Contando {guiado.posicion} de {guiado.total}
              </p>
            )}
            <h2 className="truncate text-lg font-semibold" data-testid="ajustar-titulo">
              {tituloDeRenglon(renglon)}
            </h2>
            <p className="text-sm text-barro" data-testid="ajustar-actual">
              {sinContar ? 'Sin contar' : `Ahora: ${textoDeCantidad(renglon.disponible!, renglon.unidad)}`}
              {!piezas && ` · en ${renglon.unidad}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="-mr-2 -mt-1 rounded-full px-3 py-1 text-2xl leading-none text-barro hover:bg-manteca hover:text-espresso active:bg-linea"
          >
            ×
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 corto:gap-3">
          <div className="space-y-2">
            <div className="rounded-xl border border-linea bg-vela px-4 py-2 text-right">
              <p className="text-4xl font-medium tabular-nums corto:text-3xl" data-testid="ajustar-cantidad">
                {cantidad === '' ? <span className="text-ceniza">0</span> : cantidad}
                {!piezas && <span className="ml-1 text-lg text-barro">{renglon.unidad}</span>}
              </p>
            </div>
            <TecladoCantidad valor={cantidad} onChange={setCantidad} decimales={piezas ? 0 : 3} />
          </div>

          <div className="space-y-3 corto:space-y-2">
            {!guiado && (
            <div className="flex gap-2" role="radiogroup" aria-label="Qué se registra">
              <button
                type="button"
                role="radio"
                aria-checked={modo === 'entrada'}
                disabled={sinContar}
                onClick={() => setModo('entrada')}
                className={`min-h-11 flex-1 rounded-xl px-3 py-2 text-sm disabled:opacity-50 ${opcion(modo === 'entrada')}`}
                data-testid="modo-entrada"
              >
                Llegó (suma)
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={modo === 'conteo'}
                onClick={() => setModo('conteo')}
                className={`min-h-11 flex-1 rounded-xl px-3 py-2 text-sm ${opcion(modo === 'conteo')}`}
                data-testid="modo-conteo"
              >
                Conteo (reemplaza)
              </button>
            </div>
            )}
            <p className="min-h-10 text-sm text-barro" data-testid="ajustar-previa">
              {previa
                ? `${previa.texto} · se registra como ${modo === 'entrada' ? 'Entrada' : 'Ajuste de conteo'}`
                : sinContar
                  ? 'Cuenta lo que hay en el anaquel: desde ahí la hoja lleva la cuenta.'
                  : 'Escribe la cantidad.'}
            </p>
            <label className="block space-y-1">
              <span className="text-sm text-barro">Mínimo (para avisar de reabastecer)</span>
              <input
                value={minimo}
                onChange={(e) => setMinimo(e.target.value)}
                inputMode="decimal"
                placeholder="Sin mínimo"
                className={`${campoTexto} py-2.5`}
                aria-invalid={minimoNuevo === undefined}
                data-testid="ajustar-minimo"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-sm text-barro">Nota (opcional)</span>
              <input
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                maxLength={200}
                className={`${campoTexto} py-2.5`}
                data-testid="ajustar-nota"
              />
            </label>
          </div>
        </div>

        {error && (
          <p className={`${mensajeError} mt-3`} role="alert" data-testid="ajustar-error">
            {error}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 corto:mt-2">
          <p className="text-xs text-barro">Se guarda directo en la hoja. Necesita internet.</p>
          <div className="flex gap-2">
            {guiado && (
              <button type="button" onClick={guiado.onSaltar} disabled={guardando} className={botonSecundario} data-testid="contar-saltar">
                Saltar
              </button>
            )}
            <button type="button" onClick={onCerrar} className={botonSecundario} data-testid="ajustar-cancelar">
              {guiado ? 'Terminar' : 'Cancelar'}
            </button>
            <button
              type="button"
              onClick={() => void guardar()}
              disabled={!puedeGuardar}
              className={botonPrimario}
              data-testid="guardar-ajuste"
            >
              {guardando ? 'Guardando…' : etiquetaGuardar}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
