import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  botonPrimario,
  botonSecundario,
  campoTexto,
  mensajeAviso,
  mensajeError,
  mensajeNeutro,
  opcion,
  tarjeta,
  textoError,
} from '../../componentes/estilos'
import {
  FORMULARIO_VACIO,
  LIMITE_NOMBRE,
  TIPOS_DE_PRECIO,
  datosParaGuardar,
  formularioDe,
  huboCambios,
  revisarFormulario,
  separarVariantes,
  type CampoProducto,
  type FormularioProducto,
} from '../../lib/dominio/productosEditables'
import { useCatalogoEditable } from '../../lib/hooks/catalogoEditable'
import { ErrorDeHoja } from '../../lib/sincronizacion/cliente'
import { guardarProducto } from '../../lib/sincronizacion/catalogo'
import type { ProductoDeHoja } from '../../lib/sincronizacion/protocolo'
import EstadoDeLectura from './EstadoDeLectura'

function hace(ms: number | null): string {
  if (ms === null) return 'hace un momento'
  const min = Math.max(1, Math.round((Date.now() - ms) / 60_000))
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`
}

export default function FormularioDeProducto() {
  const { id } = useParams()
  const { datos, refrescarSiViejo } = useCatalogoEditable()
  useEffect(() => {
    void refrescarSiViejo()
  }, [refrescarSiViejo])
  if (!datos) {
    return (
      <div className="mx-auto max-w-4xl p-4">
        <EstadoDeLectura />
      </div>
    )
  }
  const original = id ? (datos.productos.find((p) => p.id === id) ?? null) : null
  if (id && !original) {
    return (
      <div className="mx-auto max-w-lg space-y-3 p-8 text-center" data-testid="producto-no-existe">
        <p className={mensajeAviso}>Ese producto ya no está en la hoja.</p>
        <Link to="/catalogo" className={botonSecundario + ' inline-block'}>
          Volver al catálogo
        </Link>
      </div>
    )
  }
  return <Formulario key={id ?? 'nuevo'} original={original} />
}

function Formulario({ original: inicial }: { original: ProductoDeHoja | null }) {
  const { datos } = useCatalogoEditable()
  const navigate = useNavigate()
  const categorias = datos!.categorias
  // La versión de la hoja contra la que se compara al guardar (cambia si hubo choque).
  const [original, setOriginal] = useState(inicial)
  const [f, setF] = useState<FormularioProducto>(() => (inicial ? formularioDe(inicial) : FORMULARIO_VACIO))
  const [escribiendoVariante, setEscribiendoVariante] = useState('')
  const [intento, setIntento] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [errorHoja, setErrorHoja] = useState<string | null>(null)
  const [choque, setChoque] = useState<ProductoDeHoja | null>(null)

  const otros = useMemo(() => datos!.productos.filter((p) => p.id !== original?.id), [datos, original])
  const { errores, precio } = revisarFormulario(f, { categoriasIds: categorias.map((c) => c.id), otros })
  const cambios = huboCambios(f, original)
  const quitadas = original ? original.variantes.filter((v) => !f.variantes.includes(v)) : []
  const mostrar = (campo: CampoProducto) => (intento ? errores[campo] : undefined)

  useEffect(() => {
    setErrorHoja(null)
  }, [f])

  // Si llega una versión más nueva de la hoja y no se ha tocado nada, se carga; si ya
  // se editó, se queda la vieja y al guardar la hoja avisa del conflicto.
  const enLaHoja = JSON.stringify(inicial)
  useEffect(() => {
    if (!inicial || !original || enLaHoja === JSON.stringify(original) || huboCambios(f, original)) return
    setOriginal(inicial)
    setF(formularioDe(inicial))
    // Solo al cambiar lo que dice la hoja.
  }, [enLaHoja])

  const poner = <K extends keyof FormularioProducto>(campo: K, valor: FormularioProducto[K]) =>
    setF((x) => ({ ...x, [campo]: valor }))

  function agregarVariantes(texto: string) {
    const nuevas = separarVariantes(texto).filter(
      (v) => !f.variantes.some((x) => x.toLowerCase() === v.toLowerCase()),
    )
    if (nuevas.length) poner('variantes', [...f.variantes, ...nuevas])
    setEscribiendoVariante('')
  }

  async function guardar() {
    setIntento(true)
    if (!precio || Object.keys(errores).length) return
    setGuardando(true)
    setErrorHoja(null)
    try {
      const r = await guardarProducto(datosParaGuardar(f, precio, original))
      if (r.estado === 'conflicto') {
        // Se queda con lo que escribió; el siguiente «Guardar» ya va contra la versión nueva de la hoja.
        setChoque(r.actual)
        setOriginal(r.actual)
        return
      }
      const extra =
        r.existenciasNuevas > 0
          ? ` · ${r.existenciasNuevas} ${r.existenciasNuevas === 1 ? 'renglón nuevo' : 'renglones nuevos'} en Existencias, sin contar`
          : ''
      navigate('/catalogo', { state: { guardado: `Guardado en la hoja: ${r.producto.nombre}${extra}` } })
    } catch (e) {
      setErrorHoja(
        e instanceof ErrorDeHoja
          ? e.tipo === 'sin-conexion'
            ? 'Sin internet: no se guardó nada. Intenta cuando vuelva la conexión.'
            : e.message
          : 'No se pudo guardar en la hoja',
      )
    } finally {
      setGuardando(false)
    }
  }

  function cargarVersionDeLaHoja() {
    if (!choque) return
    setF(formularioDe(choque))
    setChoque(null)
  }

  const nuevo = !original && !inicial

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col p-4 corto:p-3">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h1 className="text-xl font-semibold" data-testid="titulo-producto">
          {nuevo ? 'Nuevo producto' : 'Editar producto'}
        </h1>
        <Link to="/catalogo" className="text-sm text-terracota-700 hover:underline">
          Cancelar
        </Link>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pb-2">
        {choque && (
          <div className={`${mensajeAviso} flex flex-wrap items-center gap-3`} role="alert" data-testid="aviso-conflicto">
            <span className="min-w-0 flex-1">
              Este producto cambió en la hoja {hace(choque.actualizado)}. Si guardas, gana tu edición.
            </span>
            <button type="button" onClick={cargarVersionDeLaHoja} className={`${botonSecundario} py-2`}>
              Cargar versión de la hoja
            </button>
          </div>
        )}
        {errorHoja && (
          <p className={mensajeError} role="alert" data-testid="error-guardar">
            {errorHoja}
          </p>
        )}
        {original?.error && (
          <p className={mensajeAviso} data-testid="aviso-error-precio">
            El precio en la hoja no sirve ({original.error}). Corrígelo aquí y el producto vuelve a venderse.
          </p>
        )}

        <section className={`${tarjeta} grid gap-3 md:grid-cols-2`}>
          <label className="block space-y-1 md:col-span-2">
            <span className="text-sm font-semibold">Nombre</span>
            <input
              value={f.nombre}
              onChange={(e) => poner('nombre', e.target.value)}
              maxLength={LIMITE_NOMBRE + 10}
              className={campoTexto}
              aria-invalid={!!mostrar('nombre')}
              data-testid="campo-nombre"
            />
            {mostrar('nombre') && <span className={textoError}>{mostrar('nombre')}</span>}
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-semibold">Categoría</span>
            <select
              value={f.categoriaId}
              onChange={(e) => poner('categoriaId', e.target.value)}
              className={campoTexto}
              aria-invalid={!!mostrar('categoriaId')}
              disabled={!!original}
              data-testid="campo-categoria"
            >
              <option value="">Elige una categoría</option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
            {mostrar('categoriaId') && <span className={textoError}>{mostrar('categoriaId')}</span>}
            {original && <span className="block text-xs text-barro">La categoría no cambia al editar (el ID la lleva).</span>}
          </label>
          <div className="space-y-1">
            <span className="text-sm font-semibold">ID</span>
            <p className="rounded-xl bg-manteca px-4 py-3 text-sm text-barro" data-testid="campo-id">
              {original ? original.id : 'Se genera al guardar'}
            </p>
          </div>
        </section>

        <section className={`${tarjeta} space-y-3`}>
          <h2 className="text-sm font-semibold">Precio</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de precio">
            {TIPOS_DE_PRECIO.map(({ tipo, texto }) => (
              <button
                key={tipo}
                type="button"
                role="radio"
                aria-checked={f.tipoPrecio === tipo}
                onClick={() => poner('tipoPrecio', tipo)}
                className={`min-h-11 whitespace-nowrap rounded-xl px-5 py-2.5 text-sm ${opcion(f.tipoPrecio === tipo)}`}
                data-testid={`tipo-precio-${tipo}`}
              >
                {texto}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {f.tipoPrecio === 'fijo' && (
              <CampoPesos etiqueta="Precio" valor={f.fijo} onChange={(v) => poner('fijo', v)} error={mostrar('fijo')} id="fijo" />
            )}
            {f.tipoPrecio === 'tarifas' && (
              <>
                <CampoPesos etiqueta="General" valor={f.general} onChange={(v) => poner('general', v)} error={mostrar('general')} id="general" />
                <CampoPesos etiqueta="Alumno" valor={f.alumno} onChange={(v) => poner('alumno', v)} error={mostrar('alumno')} id="alumno" />
              </>
            )}
            {f.tipoPrecio === 'variable' && (
              <>
                <CampoPesos etiqueta="Mínimo" valor={f.minimo} onChange={(v) => poner('minimo', v)} error={mostrar('minimo')} id="minimo" />
                <CampoPesos etiqueta="Máximo" valor={f.maximo} onChange={(v) => poner('maximo', v)} error={mostrar('maximo')} id="maximo" />
              </>
            )}
          </div>
          {f.tipoPrecio === 'variable' && (
            <p className="text-xs text-barro">El vendedor captura el precio al vender; fuera de este rango la app pide confirmar.</p>
          )}
        </section>

        <section className={`${tarjeta} space-y-3`}>
          <h2 className="text-sm font-semibold">Variantes (colores, aromas, tamaños…)</h2>
          <div className="flex flex-wrap items-center gap-2" data-testid="variantes">
            {f.variantes.length === 0 && <span className="text-sm text-barro">Sin variantes: se vende tal cual.</span>}
            {f.variantes.map((v) => (
              <span key={v} className="flex items-center gap-1 rounded-full bg-manteca py-1 pl-3 pr-1 text-sm">
                {v}
                <button
                  type="button"
                  aria-label={`Quitar ${v}`}
                  onClick={() => poner('variantes', f.variantes.filter((x) => x !== v))}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-lg leading-none text-barro hover:bg-linea active:bg-linea"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              value={escribiendoVariante}
              onChange={(e) => setEscribiendoVariante(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  agregarVariantes(escribiendoVariante)
                }
              }}
              placeholder="Agregar variante (puedes pegar varias separadas por coma)"
              aria-label="Nueva variante"
              className={campoTexto}
              data-testid="campo-variante"
            />
            <button
              type="button"
              onClick={() => agregarVariantes(escribiendoVariante)}
              disabled={!escribiendoVariante.trim()}
              className={`${botonSecundario} whitespace-nowrap`}
              data-testid="agregar-variante"
            >
              Agregar
            </button>
          </div>
          {mostrar('variantes') && <p className={textoError}>{mostrar('variantes')}</p>}
          {quitadas.length > 0 && (
            <p className={mensajeAviso} data-testid="aviso-variantes-quitadas">
              Quitar {quitadas.join(', ')} no borra lo que ya se contó en Existencias: el renglón se queda en la hoja sin usarse.
            </p>
          )}
        </section>

        {original && (
          <section className={`${tarjeta} space-y-2`} data-testid="solo-en-la-hoja">
            <h2 className="text-sm font-semibold">Solo en la hoja</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
              <dt className="text-barro">Artículo</dt>
              <dd>{original.articulo || 'Lleva su propia existencia'}</dd>
              <dt className="text-barro">Descuenta</dt>
              <dd>{original.descuenta || '1 por pieza'}</dd>
            </dl>
            <p className="text-xs text-barro">De qué existencia sale y cuánto resta se cambia en la hoja.</p>
          </section>
        )}
        {nuevo && (
          <p className={mensajeNeutro}>
            Después de guardar, en la hoja se llena <strong>Artículo</strong> y <strong>Descuenta</strong> si el producto sale de una existencia compartida (p. ej. ceras en kilos).
          </p>
        )}

        <section className={`${tarjeta} flex items-center justify-between gap-4`}>
          <div>
            <h2 className="text-sm font-semibold">Activo</h2>
            <p className="text-xs text-barro">Apagado, el producto no aparece al vender (las ventas pasadas lo conservan).</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={f.activo}
            aria-label="Activo"
            onClick={() => poner('activo', !f.activo)}
            className={`relative h-8 w-14 shrink-0 rounded-full ${f.activo ? 'bg-salvia-600' : 'bg-arena'}`}
            data-testid="campo-activo"
          >
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-vela transition-all ${f.activo ? 'left-7' : 'left-1'}`} />
          </button>
        </section>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-3 border-t border-linea pt-3">
        {!cambios && !nuevo && <span className="text-sm text-barro">Sin cambios</span>}
        <button
          type="button"
          onClick={() => void guardar()}
          disabled={guardando || (!cambios && !nuevo)}
          className={botonPrimario}
          data-testid="guardar-producto"
        >
          {guardando ? 'Guardando…' : nuevo ? 'Agregar producto' : 'Guardar cambios'}
        </button>
      </div>
    </div>
  )
}

function CampoPesos({
  etiqueta,
  valor,
  onChange,
  error,
  id,
}: {
  etiqueta: string
  valor: string
  onChange: (v: string) => void
  error?: string
  id: string
}) {
  return (
    <label className="block space-y-1">
      <span className="text-sm text-barro">{etiqueta}</span>
      <div className="flex items-center gap-2">
        <span className="text-barro">$</span>
        <input
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          inputMode="decimal"
          placeholder="0"
          className={`${campoTexto} tabular-nums`}
          aria-invalid={!!error}
          data-testid={`campo-${id}`}
        />
      </div>
      {error && <span className={textoError}>{error}</span>}
    </label>
  )
}
