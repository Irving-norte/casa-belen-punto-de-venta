import { NavLink } from 'react-router-dom'

const PESTANAS = [
  { a: '/catalogo', texto: 'Productos', end: true },
  { a: '/catalogo/existencias', texto: 'Existencias', end: false },
]

/** Título de Catálogo con sus dos pestañas: Productos y Existencias de la tienda. */
export function EncabezadoCatalogo() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
      <h1 className="text-xl font-semibold">Catálogo</h1>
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
