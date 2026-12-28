import { useRef, useState } from 'react'
import { TecladoCantidad, textoACantidad } from '../../componentes/TecladoCantidad'
import { botonPrimario, botonSecundario, campoTexto, mensajeError, opcion } from '../../componentes/estilos'
import { textoDeCambio, type CambioEnCola, type Captura } from '../../lib/dominio/colaDeExistencias'
import { textoDeCantidad, tituloDeRenglon, vistaPrevia, type RenglonMostrado } from '../../lib/dominio/inventario'
import { encolar } from '../../lib/db/cola.repo'
import { leerVinculacion } from '../../lib/db/hoja.repo'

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
 * Mínimo de un renglón de Existencias. Se cierra al guardar: a la hoja se manda
 * en segundo plano (ver enviarCola.ts). Sin internet no se captura.
 */
export default function AjustarExistencia({
  renglon,
  onCerrar,
  onGuardado,
  guiado,
  enCola,
  contar,
}: {
  renglon: RenglonMostrado
  onCerrar: () => void
  onGuardado: () => void
  /** Modo «Contar ahora»: solo conteo, con «Saltar» y el avance (3 de 40). */
  guiado?: { posicion: number; total: number; onSaltar: () => void }
  /** Lo de este renglón que todavía no llega a la hoja. */
  enCola: Captura[]
  /** Abrir directo en «Conteo» («Volver a contar»). */
  contar?: boolean
}) {
  const sinContar = renglon.disponible === null
  const [modo, setModo] = useState<Modo>(sinContar || guiado || contar ? 'conteo' : 'entrada')
  const [cantidad, setCantidad] = useState('')
  // El mínimo que ya se capturó manda sobre el de la hoja, aunque no haya llegado.
  const minimoEnCola = enCola.flatMap((c) => (c.cambio.tipo === 'minimo' ? [c.cambio.minimo] : [])).at(-1)
  const minimoInicial = minimoEnCola === undefined ? renglon.minimo : minimoEnCola
  const [minimo, setMinimo] = useState(aTexto(minimoInicial))
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const piezas = renglon.unidad === 'pieza' || !renglon.unidad
  const numero = textoACantidad(cantidad)
  const minimoNuevo = minimoDeTexto(minimo)
  // Contra el que había al abrir: si la hoja se relee mientras tanto, no se reescribe el viejo.
  const minimoAlAbrir = useRef(minimoInicial)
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
    if (!navigator.onLine) {
      setError('Sin internet: no se guardó nada. Intenta cuando vuelva la conexión.')
      return
    }
    setGuardando(true)
    setError(null)
    try {
      const vinculacion = await leerVinculacion()
      if (!vinculacion) throw new Error('Esta tablet no está vinculada con la hoja')
      const cambios: CambioEnCola[] = []
      if (hayCantidad) cambios.push({ tipo: modo, cantidad: numero!, ...(nota.trim() ? { nota: nota.trim() } : {}) })
      if (cambioElMinimo) cambios.push({ tipo: 'minimo', minimo: minimoNuevo })
      await encolar(
        cambios.map((cambio) => ({
          id: crypto.randomUUID(),
          url: vinculacion.url,
          clave: renglon.clave,
          titulo: tituloDeRenglon(renglon),
          unidad: renglon.unidad,
          creadaEn: Date.now(),
          cambio,
        })),
      )
      onGuardado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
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
              {enCola.length > 0 && ` · guardando ${enCola.map(textoDeCambio).join(', ')}`}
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
          <p className="text-xs text-barro">Se manda a la hoja sin hacerte esperar. Necesita internet.</p>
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
              {etiquetaGuardar}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
