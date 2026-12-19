import { Link } from 'react-router-dom'
import { botonSecundario, mensajeAviso, mensajeError } from '../../componentes/estilos'
import { useCatalogoEditable } from '../../lib/hooks/catalogoEditable'

/** Lo que se ve mientras el catálogo de la hoja no está listo: cargando, sin internet o con error. */
export default function EstadoDeLectura() {
  const { cargando, error, recargar } = useCatalogoEditable()

  if (cargando && !error) {
    return (
      <p className="py-16 text-center text-barro" role="status" data-testid="catalogo-cargando">
        Leyendo la hoja…
      </p>
    )
  }
  if (!error) return null

  const sinInternet = error.tipo === 'sin-conexion' || !navigator.onLine
  const sinVincular = error.tipo === 'sin-clave'
  return (
    <div className="mx-auto max-w-lg space-y-3 py-12 text-center" data-testid="catalogo-error">
      <p className={sinInternet || sinVincular ? mensajeAviso : mensajeError} role="alert">
        {sinInternet
          ? 'Sin internet. El catálogo se edita directo en la hoja, así que necesita conexión.'
          : sinVincular
            ? 'Esta tablet no está vinculada con la hoja.'
            : error.tipo === 'version'
              ? 'La hoja todavía no está actualizada para editar el catálogo desde la app. Hay que pegar el script nuevo en la hoja.'
              : error.mensaje}
      </p>
      <div className="flex justify-center gap-2">
        {sinVincular ? (
          <Link to="/sincronizacion" className={botonSecundario}>
            Ir a Sincronización
          </Link>
        ) : (
          <button type="button" onClick={() => void recargar()} className={botonSecundario} disabled={cargando}>
            {cargando ? 'Leyendo…' : 'Reintentar'}
          </button>
        )}
      </div>
    </div>
  )
}
