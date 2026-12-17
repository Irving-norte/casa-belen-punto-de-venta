import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ActivarAvisos } from '../../componentes/ActivarAvisos'
import { botonPrimario, campoTexto, etiquetaAviso, opcion, tarjeta } from '../../componentes/estilos'
import type { Apartado } from '../../lib/dominio/tipos'
import {
  NOMBRE_GRUPO,
  agruparPorEntrega,
  coincideBusqueda,
  diasParaEntrega,
  fechaEntregaCorta,
  folioApartado,
  textoProduccion,
} from '../../lib/dominio/apartados'
import { formatear } from '../../lib/dominio/dinero'
import { useAnticiposPorApartado, useApartados } from '../../lib/hooks/useCaja'

type Vista = 'abiertos' | 'cerrados'

export default function Apartados() {
  const apartados = useApartados()
  const dejado = useAnticiposPorApartado()
  const navegar = useNavigate()
  const [busqueda, setBusqueda] = useState('')
  const [vista, setVista] = useState<Vista>('abiertos')
  if (!apartados || !dejado) return null

  const abiertos = apartados.filter((a) => a.estado === 'abierto')
  const cerrados = apartados.filter((a) => a.estado !== 'abierto')
  const visibles = (vista === 'abiertos' ? abiertos : cerrados).filter((a) => coincideBusqueda(a, busqueda))

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col gap-3 p-4 corto:gap-2 corto:p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold">Apartados</h1>
        <button
          type="button"
          onClick={() => navegar('/apartados/nuevo')}
          className={`${botonPrimario} corto:py-2.5`}
          data-testid="nuevo-apartado"
        >
          + Nuevo apartado
        </button>
      </div>

      <ActivarAvisos avisarBloqueo className="corto:py-2" />

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar por cliente, pedido o folio"
          aria-label="Buscar apartado"
          className={`${campoTexto} min-w-0 flex-1 corto:py-2`}
        />
        <div className="flex gap-2" role="radiogroup" aria-label="Qué apartados ver">
          {(['abiertos', 'cerrados'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={vista === v}
              onClick={() => setVista(v)}
              className={'rounded-xl px-4 py-2.5 text-sm corto:py-2 ' + opcion(vista === v)}
            >
              {v === 'abiertos' ? `Abiertos (${abiertos.length})` : `Entregados y cancelados (${cerrados.length})`}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" data-testid="apartados-lista">
        {visibles.length === 0 ? (
          <p className="py-10 text-center text-barro" data-testid="apartados-vacio">
            {busqueda
              ? 'No hay apartados con esa búsqueda.'
              : vista === 'abiertos'
                ? 'No hay apartados abiertos.'
                : 'Todavía no hay apartados entregados ni cancelados.'}
          </p>
        ) : vista === 'abiertos' ? (
          <div className="space-y-4">
            {agruparPorEntrega(visibles).map(({ grupo, apartados: lista }) => (
              <section key={grupo} aria-label={NOMBRE_GRUPO[grupo]} data-testid="apartados-grupo" data-grupo={grupo}>
                <h2 className="mb-1 text-sm font-semibold text-barro">
                  {NOMBRE_GRUPO[grupo]} ({lista.length})
                </h2>
                <Lista apartados={lista} dejado={dejado} />
              </section>
            ))}
          </div>
        ) : (
          <Lista apartados={visibles} dejado={dejado} />
        )}
      </div>
    </div>
  )
}

function Lista({ apartados, dejado }: { apartados: Apartado[]; dejado: Map<string, number> }) {
  return (
    <ul className={`${tarjeta} divide-y divide-linea p-0`}>
      {apartados.map((a) => {
        const produccion = a.estado === 'abierto' ? textoProduccion(a.produccion) : null
        const dias = diasParaEntrega(a.fechaEntrega)
        return (
          <li key={a.id} data-testid="apartado-fila" data-folio={folioApartado(a.folio)} data-estado={a.estado}>
            <Link to={`/apartados/${a.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-manteca active:bg-linea">
              <span className="w-16 shrink-0 text-sm text-barro">{folioApartado(a.folio)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{a.titulo}</span>
                <span className="block truncate text-sm text-barro">
                  {a.cliente} · entrega {fechaEntregaCorta(a.fechaEntrega)}
                </span>
              </span>
              {produccion && (
                <span
                  className={a.produccion === 'listo' ? 'rounded-full bg-salvia-100 px-2.5 py-0.5 text-xs font-semibold text-salvia-800' : etiquetaAviso}
                  data-testid="apartado-produccion"
                >
                  {produccion}
                </span>
              )}
              {a.estado === 'abierto' && dias < 0 && (
                <span className="rounded-full bg-peligro-50 px-2.5 py-0.5 text-xs font-semibold text-peligro-600">Vencido</span>
              )}
              {a.estado !== 'abierto' && (
                <span className={etiquetaAviso}>{a.estado === 'entregado' ? 'Entregado' : 'Cancelado'}</span>
              )}
              <span className="w-24 shrink-0 text-right text-sm tabular-nums">
                <span className="block text-xs text-barro">Dejó</span>
                {formatear(dejado.get(a.id) ?? 0)}
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
