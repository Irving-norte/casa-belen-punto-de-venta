import { Navigate, NavLink, Outlet, Route, Routes } from 'react-router-dom'
import { BarraVentas } from './componentes/BarraVentas'
import AvisoActualizacion from './componentes/AvisoActualizacion'
import CampanaApartados from './componentes/CampanaApartados'
import BotonImpresora from './componentes/BotonImpresora'
import IndicadorHoja from './componentes/IndicadorHoja'
import { useCajaAbierta } from './lib/hooks/useCaja'
import { useColaDeExistencias } from './lib/hooks/colaDeExistencias'
import { formatearHora } from './lib/formato'
import { ES_QA } from './lib/entorno'
import Apertura from './pantallas/Apertura'
import Vender from './pantallas/Vender'
import Cobrar from './pantallas/Cobrar'
import Ticket from './pantallas/Ticket'
import Ventas from './pantallas/Ventas'
import Gastos from './pantallas/Gastos'
import Corte from './pantallas/Corte'
import Apartados from './pantallas/apartados/Apartados'
import NuevoApartado from './pantallas/apartados/NuevoApartado'
import DetalleApartado from './pantallas/apartados/DetalleApartado'
import EntregarApartado from './pantallas/apartados/EntregarApartado'
import Vincular from './pantallas/Vincular'
import Sincronizacion from './pantallas/Sincronizacion'
import LayoutCatalogo from './pantallas/catalogo/LayoutCatalogo'
import ListaProductos from './pantallas/catalogo/ListaProductos'
import FormularioDeProducto from './pantallas/catalogo/FormularioDeProducto'
import ListaExistencias from './pantallas/catalogo/ListaExistencias'

const NAV = [
  { a: '/', texto: 'Vender' },
  { a: '/ventas', texto: 'Ventas del día' },
  { a: '/apartados', texto: 'Apartados' },
  { a: '/gastos', texto: 'Gastos' },
  { a: '/corte', texto: 'Corte' },
  { a: '/catalogo', texto: 'Catálogo' },
]

export default function App() {
  const caja = useCajaAbierta()
  const sinGuardar = useColaDeExistencias().rechazadas.length

  return (
    <div className="flex h-full flex-col">
      {ES_QA && (
        <div
          className="shrink-0 bg-ambar-100 px-4 py-1 text-center text-xs font-semibold tracking-wide text-ambar-800"
          data-testid="franja-qa"
        >
          QA · datos de prueba — no usar para ventas reales
        </div>
      )}
      <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-linea bg-vela px-3 py-2 corto:py-1 lg:gap-x-4 lg:px-4">
        <div className="flex items-center gap-2">
          <img src={`${import.meta.env.BASE_URL}icons/marca.png`} alt="" className="h-8 w-auto corto:h-7" />
          <div className="leading-tight">
            <p className="text-[11px] tracking-[0.14em] text-barro max-lg:hidden">CASA BELÉN</p>
            <p className="text-sm font-medium max-lg:sr-only">Punto de venta</p>
          </div>
        </div>

        {caja && (
          <nav className="flex gap-1">
            {NAV.map(({ a, texto }) => (
              <NavLink
                key={a}
                to={a}
                end={a === '/'}
                className={({ isActive }) =>
                  'border-b-3 px-2 py-2 text-sm corto:py-1.5 lg:px-4 ' +
                  (isActive
                    ? 'rounded-t-lg border-terracota-500 font-semibold text-espresso'
                    : 'rounded-lg border-transparent text-barro hover:bg-manteca hover:text-espresso active:bg-linea')
                }
              >
                {texto}
                {a === '/catalogo' && sinGuardar > 0 && (
                  <span
                    className="ml-1 inline-block h-2 w-2 rounded-full bg-peligro-600 align-top"
                    aria-hidden="true"
                    data-testid="aviso-sin-guardar"
                  />
                )}
              </NavLink>
            ))}
          </nav>
        )}

        <div className="ml-auto flex items-center gap-1.5 text-xs text-barro lg:gap-3">
          <BotonImpresora />
          <IndicadorHoja />
          {caja && (
            <span data-testid="caja-abierta" className="whitespace-nowrap">
              Caja <span className="max-lg:sr-only">abierta desde </span>{formatearHora(caja.abiertaEn)}
            </span>
          )}
          {caja && <CampanaApartados />}
        </div>
      </header>

      <AvisoActualizacion />

      <main className="min-h-0 flex-1">
        {caja === undefined ? null : (
          <Routes>
            {/* La hoja se vincula y se revisa con o sin caja abierta. */}
            <Route path="/vincular" element={<Vincular />} />
            <Route path="/sincronizacion" element={<Sincronizacion />} />
            {/* El catálogo se edita directo en la hoja: no necesita caja abierta. */}
            <Route path="/catalogo" element={<LayoutCatalogo />}>
              <Route index element={<ListaProductos />} />
              <Route path="existencias" element={<ListaExistencias />} />
              <Route path="nuevo" element={<FormularioDeProducto />} />
              <Route path=":id" element={<FormularioDeProducto />} />
            </Route>
            {caja === null ? (
              <Route path="*" element={<Apertura />} />
            ) : (
              <>
                <Route element={<LayoutVenta />}>
                  <Route path="/" element={<Vender />} />
                  <Route path="/cobrar" element={<Cobrar />} />
                </Route>
                <Route path="/venta/:id" element={<Ticket />} />
                <Route path="/ventas" element={<Ventas caja={caja} />} />
                <Route path="/apartados" element={<Apartados />} />
                <Route path="/apartados/nuevo" element={<NuevoApartado />} />
                <Route path="/apartados/:id" element={<DetalleApartado />} />
                <Route path="/apartados/:id/entregar" element={<EntregarApartado />} />
                <Route path="/gastos" element={<Gastos caja={caja} />} />
                <Route path="/corte" element={<Corte caja={caja} />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </>
            )}
          </Routes>
        )}
      </main>
    </div>
  )
}

/** Vender y Cobrar comparten las pestañas de las ventas abiertas. */
function LayoutVenta() {
  return (
    <div className="flex h-full flex-col">
      <BarraVentas />
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
    </div>
  )
}
