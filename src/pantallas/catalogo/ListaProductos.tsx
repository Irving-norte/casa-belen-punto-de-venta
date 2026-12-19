import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Modal } from '../../componentes/Modal'
import {
  atajo,
  botonPrimario,
  campoTexto,
  etiquetaAviso,
  mensajeExito,
  opcion,
  tarjeta,
} from '../../componentes/estilos'
import { ETIQUETA_TIPO, textoDePrecio } from '../../lib/dominio/productosEditables'
import { normalizarBusqueda } from '../../lib/formato'
import { useCatalogoEditable } from '../../lib/hooks/catalogoEditable'
import EstadoDeLectura from './EstadoDeLectura'
import { EncabezadoCatalogo } from './PestanasCatalogo'

export default function ListaProductos() {
  const { datos, error, cargando, recargar, refrescarSiViejo } = useCatalogoEditable()
  useEffect(() => {
    void refrescarSiViejo()
  }, [refrescarSiViejo])
  const aviso = (useLocation().state as { guardado?: string } | null)?.guardado
  const [busqueda, setBusqueda] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [verInactivos, setVerInactivos] = useState(false)
  const [eligiendoCategoria, setEligiendoCategoria] = useState(false)

  const nombreCategoria = useMemo(() => new Map((datos?.categorias ?? []).map((c) => [c.id, c.nombre])), [datos])
  const productos = useMemo(() => {
    const q = normalizarBusqueda(busqueda)
    return (datos?.productos ?? []).filter(
      (p) =>
        (verInactivos || p.activo) &&
        (!categoriaId || p.categoriaId === categoriaId) &&
        (!q || normalizarBusqueda(`${p.nombre} ${nombreCategoria.get(p.categoriaId) ?? ''}`).includes(q)),
    )
  }, [datos, busqueda, categoriaId, verInactivos, nombreCategoria])
  const inactivos = (datos?.productos ?? []).filter((p) => !p.activo).length

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col gap-3 p-4 corto:gap-2 corto:p-3">
      <EncabezadoCatalogo leidoEn={datos?.pedidoEn ?? null} actualizando={cargando} onActualizar={() => void recargar()} />

      {!datos ? (
        <EstadoDeLectura />
      ) : (
        <>
          {error && (
            <p className="rounded-xl bg-ambar-100 px-4 py-2 text-sm text-ambar-800" role="status">
              No se pudo actualizar desde la hoja: {error.mensaje}
            </p>
          )}
          {aviso && (
            <p className={mensajeExito} role="status" data-testid="catalogo-guardado">
              {aviso}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar producto…"
              aria-label="Buscar producto"
              className={`${campoTexto} min-w-48 flex-1 corto:py-2`}
            />
            <button
              type="button"
              onClick={() => setEligiendoCategoria(true)}
              className={`${atajo} min-h-11`}
              data-testid="filtro-categoria"
            >
              Categoría: {categoriaId ? (nombreCategoria.get(categoriaId) ?? '—') : 'Todas'}
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={verInactivos}
              onClick={() => setVerInactivos((v) => !v)}
              className={`min-h-11 rounded-full px-4 py-2 text-sm ${opcion(verInactivos)}`}
              data-testid="ver-inactivos"
            >
              Ver inactivos{inactivos ? ` (${inactivos})` : ''}
            </button>
            <Link to="/catalogo/nuevo" className={`${botonPrimario} py-3 text-center`} data-testid="nuevo-producto">
              + Nuevo producto
            </Link>
          </div>

          {productos.length === 0 ? (
            <p className="py-10 text-center text-barro" data-testid="sin-productos">
              No hay productos con ese filtro.
            </p>
          ) : (
            <ul className={`${tarjeta} min-h-0 flex-1 divide-y divide-linea overflow-y-auto p-0`} data-testid="lista-productos">
              {productos.map((p) => (
                <li key={p.id}>
                  <Link
                    to={`/catalogo/${encodeURIComponent(p.id)}`}
                    className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-manteca active:bg-linea"
                    data-testid="producto-fila"
                  >
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate font-medium ${p.activo ? '' : 'text-barro'}`}>{p.nombre}</span>
                      <span className="block truncate text-xs text-barro">
                        {nombreCategoria.get(p.categoriaId) ?? 'Sin categoría'}
                        {p.variantes.length > 0 && ` · ${p.variantes.length} variantes`}
                      </span>
                    </span>
                    {p.error ? (
                      <span className={etiquetaAviso}>Revisar precio</span>
                    ) : (
                      <span className="rounded-full bg-manteca px-2.5 py-0.5 text-xs font-semibold text-barro">
                        {ETIQUETA_TIPO[p.precio!.tipo]}
                      </span>
                    )}
                    {!p.activo && <span className={etiquetaAviso}>Inactivo</span>}
                    <span className="w-44 text-right text-sm tabular-nums">{p.error ? '—' : textoDePrecio(p)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {eligiendoCategoria && datos && (
        <Modal titulo="Categoría" onCerrar={() => setEligiendoCategoria(false)}>
          <div className="flex flex-wrap gap-2">
            {[{ id: '', nombre: 'Todas' }, ...datos.categorias].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setCategoriaId(c.id)
                  setEligiendoCategoria(false)
                }}
                className={`min-h-11 rounded-full px-4 py-2 text-sm ${opcion(c.id === categoriaId)}`}
              >
                {c.nombre}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
