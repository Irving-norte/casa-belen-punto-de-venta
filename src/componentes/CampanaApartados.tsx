import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { entregasUrgentes, fechaEntregaCorta } from '../lib/dominio/apartados'
import { useApartados, useDiaActual } from '../lib/hooks/useCaja'

/**
 * Campana del encabezado: cuántas entregas de apartados son urgentes (vencidas,
 * de hoy o de los próximos 7 días) y, al tocarla, cuáles son. El número no baja
 * al abrir el menú: baja cuando el apartado se entrega, se cancela o cambia de
 * fecha. Se calcula con los datos locales, así que funciona sin internet.
 */
export default function CampanaApartados() {
  const apartados = useApartados()
  const dia = useDiaActual() // recalcula al empezar un día nuevo
  const urgentes = useMemo(
    () => (apartados ? entregasUrgentes(apartados) : []),
    [apartados, dia],
  )
  const [abierto, setAbierto] = useState(false)
  const raiz = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const { pathname } = useLocation()

  // Se cierra al navegar.
  useEffect(() => setAbierto(false), [pathname])

  // Se cierra al tocar fuera y con Escape (devolviendo el foco a la campana).
  useEffect(() => {
    if (!abierto) return
    const fuera = (e: PointerEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setAbierto(false)
      boton.current?.focus()
    }
    document.addEventListener('pointerdown', fuera)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', fuera)
      document.removeEventListener('keydown', escape)
    }
  }, [abierto])

  if (apartados === undefined) return null
  const n = urgentes.length

  return (
    <div ref={raiz} className="relative">
      <button
        ref={boton}
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-controls="menu-entregas"
        aria-label={n === 0 ? 'Notificaciones: sin entregas urgentes' : `Notificaciones: ${n} ${n === 1 ? 'entrega urgente' : 'entregas urgentes'}`}
        data-testid="campana-apartados"
        // 44 px para el dedo. Los márgenes negativos (la campana tiene aire de sobra alrededor del ícono)
        // evitan que el encabezado se parta en dos renglones en la tablet de 8.7".
        className={`relative -ml-1 -mr-2 grid size-11 place-items-center rounded-lg text-espresso hover:bg-manteca active:bg-linea -my-1 corto:-my-1.5 ${abierto ? 'bg-manteca' : ''}`}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {n > 0 && (
          <span
            data-testid="campana-numero"
            aria-hidden="true"
            className="absolute right-0 top-0.5 min-w-[18px] rounded-full bg-terracota-600 px-1 text-center text-[11px] font-semibold leading-[18px] text-vela"
          >
            {n > 99 ? '99+' : n}
          </span>
        )}
      </button>

      {abierto && (
        <div
          id="menu-entregas"
          data-testid="menu-entregas"
          className="absolute right-0 top-full z-40 mt-1 max-h-[min(24rem,calc(100dvh-6rem))] w-90 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-linea bg-vela shadow-[0_8px_24px_rgba(44,24,16,0.18)]"
        >
          {n === 0 ? (
            <p data-testid="sin-entregas-urgentes" className="flex h-14 items-center px-4 text-sm text-barro">
              No hay entregas urgentes
            </p>
          ) : (
            <ul>
              {urgentes.map((a) => (
                <li key={a.id} className="border-t border-linea first:border-t-0">
                  <Link
                    to={`/apartados/${a.id}`}
                    onClick={() => setAbierto(false)}
                    data-testid="entrega-urgente"
                    className="flex h-14 flex-col justify-center gap-0.5 px-4 hover:bg-manteca active:bg-linea"
                  >
                    <span className="truncate font-medium text-espresso">{a.titulo}</span>
                    <span className="text-xs text-barro">Entrega {fechaEntregaCorta(a.fechaEntrega)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
