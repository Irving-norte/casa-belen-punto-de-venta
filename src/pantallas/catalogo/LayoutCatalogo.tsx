import { Outlet } from 'react-router-dom'
import { ProveedorCatalogoEditable } from '../../lib/hooks/catalogoEditable'

/** Productos y (más adelante) Existencias comparten lo que se lee de la hoja. */
export default function LayoutCatalogo() {
  return (
    <ProveedorCatalogoEditable>
      <div className="h-full">
        <Outlet />
      </div>
    </ProveedorCatalogoEditable>
  )
}
