import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { atajo } from '../../componentes/estilos'
import { useSincronizacion } from '../../lib/hooks/sincronizacion'

const PESTANAS = [
  { a: '/catalogo', texto: 'Productos', end: true },
  { a: '/catalogo/existencias', texto: 'Existencias', end: false },
]

/** Título de Catálogo con sus dos pestañas: Productos y Existencias de la tienda. */
export function EncabezadoCatalogo({
  leidoEn,
  actualizando,
  onActualizar,
}: {
  /** Cuándo se leyó de la hoja lo que se ve; null si todavía no hay nada. */
  leidoEn: number | null
  actualizando: boolean
  onActualizar: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
      <h1 className="text-xl font-semibold">Catálogo</h1>
      {leidoEn !== null && <Actualizacion leidoEn={leidoEn} actualizando={actualizando} onActualizar={onActualizar} />}
      <div className="flex gap-1">
        {PESTANAS.map(({ a, texto, end }) => (
          <NavLink
            key={a}
            to={a}
            end={end}
            className={({ isActive }) =>
              'min-h-11 border-b-3 px-4 py-2 text-sm font-medium ' +
              (isActive
                ? 'rounded-t-lg border-terracota-500 font-semibold text-espresso'
                : 'rounded-lg border-transparent text-barro hover:bg-manteca hover:text-espresso active:bg-linea')
            }
          >
            {texto}
          </NavLink>
        ))}
      </div>
    </div>
  )
}

function hace(ms: number): string {
  const min = Math.floor((Date.now() - ms) / 60_000)
  if (min < 1) return 'hace un momento'
  if (min < 60) return `hace ${min} min`
  const h = Math.floor(min / 60)
  return h < 24 ? `hace ${h} h` : `hace ${Math.floor(h / 24)} días`
}

function Actualizacion({ leidoEn, actualizando, onActualizar }: { leidoEn: number; actualizando: boolean; onActualizar: () => void }) {
  const { enLinea } = useSincronizacion()
  // Vuelve a pintar para que «hace X min» avance.
  const [, setTic] = useState(0)
  useEffect(() => {
    const reloj = setInterval(() => setTic((n) => n + 1), 30_000)
    return () => clearInterval(reloj)
  }, [])
  return (
    <div className="ml-auto flex items-center gap-2">
      <span className="text-xs text-barro" role="status" data-testid="catalogo-actualizado">
        {actualizando ? 'Actualizando…' : `${enLinea ? '' : 'Sin internet · '}Actualizado ${hace(leidoEn)}`}
      </span>
      <button type="button" onClick={onActualizar} disabled={actualizando} className={`${atajo} min-h-11`} data-testid="catalogo-actualizar">
        Actualizar
      </button>
    </div>
  )
}
