import { useEffect, useMemo, useRef, useState } from 'react'
import { atajo, campoTexto, mensajeAviso, mensajeError, mensajeExito, opcion, tarjeta } from '../../componentes/estilos'
import { quitarDeLaCola, reintentarDeLaCola } from '../../lib/db/cola.repo'
import { textoDeCambio, type Captura } from '../../lib/dominio/colaDeExistencias'
import {
  TEXTO_DE_ESTADO,
  renglonesMostrados,
  textoDeCantidad,
  textoUltimoConteo,
  tituloDeRenglon,
  type EstadoDeExistencia,
  type RenglonMostrado,
} from '../../lib/dominio/inventario'
import { normalizarBusqueda } from '../../lib/formato'
import { useCatalogo } from '../../lib/hooks/catalogo'
import { useCatalogoEditable } from '../../lib/hooks/catalogoEditable'
import { useColaDeExistencias } from '../../lib/hooks/colaDeExistencias'
import AjustarExistencia from './AjustarExistencia'
import { EncabezadoCatalogo } from './PestanasCatalogo'

type Filtro = 'todo' | 'reabastecer' | 'sin-contar'

const COLOR_DE_ESTADO: Record<EstadoDeExistencia, string> = {
  'en-orden': 'bg-salvia-100 text-salvia-800',
  reabastecer: 'bg-ambar-100 text-ambar-800',
  agotado: 'bg-peligro-50 text-peligro-600',
  'sin-contar': 'bg-manteca text-barro',
}

export default function ListaExistencias() {
  const {
    inventario,
    inventarioLeidoEn,
    ventasPendientes,
    cargandoInventario,
    errorInventario,
    recargarInventario,
    refrescarInventarioSiViejo,
  } = useCatalogoEditable()
  const { porId } = useCatalogo()
  const { enCola, rechazadas, espera, guardado } = useColaDeExistencias()
  const [busqueda, setBusqueda] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todo')
  const [ajustando, setAjustando] = useState<{ clave: string; contar?: boolean } | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // «Contar ahora»: recorre, uno tras otro, los renglones que estaban sin contar al empezar.
  const [guia, setGuia] = useState<{ claves: string[]; i: number; contados: number } | null>(null)
  // Solo las confirmaciones que lleguen estando aquí.
  const vista = useRef(guardado?.n ?? 0)
  useEffect(() => {
    if (!guardado || guardado.n === vista.current) return
    vista.current = guardado.n
    setAviso(guardado.texto)
  }, [guardado])
  const enColaPorClave = useMemo(() => {
    const porClave = new Map<string, Captura[]>()
    for (const c of enCola) porClave.set(c.clave, [...(porClave.get(c.clave) ?? []), c])
    return porClave
  }, [enCola])
  const deRenglon = (clave: string) => enColaPorClave.get(clave) ?? []

  useEffect(() => {
    void refrescarInventarioSiViejo()
    const alVolverElInternet = () => void recargarInventario()
    window.addEventListener('online', alVolverElInternet)
    return () => window.removeEventListener('online', alVolverElInternet)
  }, [refrescarInventarioSiViejo, recargarInventario])

  const renglones = useMemo(
    () => (inventario ? renglonesMostrados(inventario, ventasPendientes, (id) => porId.get(id)) : null),
    [inventario, ventasPendientes, porId],
  )
  const porReabastecer = renglones?.filter((r) => r.estado === 'reabastecer' || r.estado === 'agotado').length ?? 0
  const sinContar = renglones?.filter((r) => r.estado === 'sin-contar').length ?? 0
  // Los que ya se contaron y van en camino no se vuelven a pedir en «Contar ahora».
  const porContar = (renglones ?? []).filter(
    (r) => r.estado === 'sin-contar' && !deRenglon(r.clave).some((c) => c.cambio.tipo === 'conteo'),
  )
  const visibles = useMemo(() => {
    const q = normalizarBusqueda(busqueda)
    return (renglones ?? []).filter(
      (r) =>
        (filtro === 'todo' ||
          (filtro === 'reabastecer' ? r.estado === 'reabastecer' || r.estado === 'agotado' : r.estado === 'sin-contar')) &&
        (!q || normalizarBusqueda(tituloDeRenglon(r)).includes(q)),
    )
  }, [renglones, busqueda, filtro])
  const renglonGuiado = guia ? (renglones?.find((r) => r.clave === guia.claves[guia.i]) ?? null) : null
  const renglonAjustado = ajustando ? (renglones?.find((r) => r.clave === ajustando.clave) ?? null) : null

  function avanzar(contado: boolean) {
    if (!guia) return
    const contados = guia.contados + (contado ? 1 : 0)
    if (guia.i + 1 >= guia.claves.length) {
      setGuia(null)
      setAviso(
        contados === 0
          ? 'No se contó nada.'
          : `Listo: ${contados} ${contados === 1 ? 'conteo' : 'conteos'}.`,
      )
    } else {
      setGuia({ ...guia, i: guia.i + 1, contados })
    }
  }

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col gap-3 p-4 corto:gap-2 corto:p-3">
      <EncabezadoCatalogo leidoEn={inventarioLeidoEn} actualizando={cargandoInventario} onActualizar={() => void recargarInventario()} />

      {!renglones ? (
        errorInventario ? (
          <div className="mx-auto max-w-lg space-y-3 py-12 text-center" data-testid="existencias-error">
            <p className={errorInventario.tipo === 'sin-conexion' || !navigator.onLine ? mensajeAviso : mensajeError} role="alert">
              {errorInventario.tipo === 'sin-conexion' || !navigator.onLine
                ? 'Sin internet. Las existencias se editan directo en la hoja, así que necesitan conexión.'
                : errorInventario.tipo === 'version'
                  ? 'La hoja todavía no está actualizada para esto. Hay que pegar el script nuevo en la hoja.'
                  : errorInventario.mensaje}
            </p>
            <button type="button" onClick={() => void recargarInventario()} disabled={cargandoInventario} className={atajo}>
              {cargandoInventario ? 'Leyendo…' : 'Reintentar'}
            </button>
          </div>
        ) : (
          <p className="py-16 text-center text-barro" role="status" data-testid="existencias-cargando">
            Leyendo la hoja…
          </p>
        )
      ) : (
        <>
          {errorInventario && (
            <p className={mensajeAviso} role="status">
              No se pudo actualizar desde la hoja: {errorInventario.mensaje}
            </p>
          )}
          {rechazadas.length > 0 && (
            <div className={mensajeError} role="alert" data-testid="capturas-rechazadas">
              <p className="font-semibold">No se guardó en la hoja:</p>
              <ul className="max-h-40 overflow-y-auto">
                {rechazadas.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-1" data-testid="captura-rechazada">
                    <span className="min-w-0 flex-1">
                      {c.titulo} · {textoDeCambio(c)}. {c.rechazo!.motivo}
                    </span>
                    {!c.rechazo!.recontar ? (
                      <button type="button" className={`${atajo} min-h-11`} onClick={() => void reintentarDeLaCola(c.id)} data-testid="captura-reintentar">
                        Reintentar
                      </button>
                    ) : (
                      renglones.some((r) => r.clave === c.clave) && (
                        <button type="button" className={`${atajo} min-h-11`} onClick={() => setAjustando({ clave: c.clave, contar: true })} data-testid="captura-recontar">
                          Volver a contar
                        </button>
                      )
                    )}
                    <button type="button" className={`${atajo} min-h-11`} onClick={() => void quitarDeLaCola(new Set([c.id]))} data-testid="captura-descartar">
                      Descartar
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {espera && (
            <p className={mensajeAviso} role="status" data-testid="capturas-en-espera">
              {enCola.length === 1 ? '1 cambio sin mandar' : `${enCola.length} cambios sin mandar`}. {espera.replace(/\.?$/, '.')} Se reintenta solo.
            </p>
          )}
          {aviso && (
            <p className={mensajeExito} role="status" data-testid="existencias-guardado">
              {aviso}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar producto o artículo…"
              aria-label="Buscar existencia"
              className={`${campoTexto} min-w-48 flex-1 corto:py-2`}
            />
            {(
              [
                ['todo', 'Todo'],
                ['reabastecer', `Reabastecer (${porReabastecer})`],
                ['sin-contar', `Sin contar (${sinContar})`],
              ] as const
            ).map(([valor, texto]) => (
              <button
                key={valor}
                type="button"
                role="radio"
                aria-checked={filtro === valor}
                onClick={() => setFiltro(valor)}
                className={`min-h-11 rounded-full px-4 py-2 text-sm ${opcion(filtro === valor)}`}
                data-testid={`filtro-${valor}`}
              >
                {texto}
              </button>
            ))}
            {porContar.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setAviso(null)
                  setGuia({ claves: porContar.map((r) => r.clave), i: 0, contados: 0 })
                }}
                className="min-h-11 rounded-full bg-terracota-600 px-4 py-2 text-sm font-semibold text-vela hover:bg-terracota-700 active:bg-terracota-800"
                data-testid="contar-ahora"
              >
                Contar ahora ({porContar.length})
              </button>
            )}
          </div>

          {visibles.length === 0 ? (
            <p className="py-10 text-center text-barro" data-testid="sin-existencias">
              No hay existencias con ese filtro.
            </p>
          ) : (
            <ul className={`${tarjeta} min-h-0 flex-1 divide-y divide-linea overflow-y-auto p-0`} data-testid="lista-existencias">
              {visibles.map((r) => (
                <FilaDeExistencia key={r.clave} r={r} enCola={deRenglon(r.clave)} onAjustar={() => setAjustando({ clave: r.clave })} />
              ))}
            </ul>
          )}
        </>
      )}

      {renglonGuiado && guia && (
        <AjustarExistencia
          key={renglonGuiado.clave}
          renglon={renglonGuiado}
          guiado={{ posicion: guia.i + 1, total: guia.claves.length, onSaltar: () => avanzar(false) }}
          onCerrar={() => {
            setGuia(null)
            if (guia.contados > 0) setAviso(`Terminaste: ${guia.contados} ${guia.contados === 1 ? 'conteo' : 'conteos'}.`)
          }}
          enCola={deRenglon(renglonGuiado.clave)}
          onGuardado={() => avanzar(true)}
        />
      )}

      {renglonAjustado && (
        <AjustarExistencia
          renglon={renglonAjustado}
          onCerrar={() => setAjustando(null)}
          enCola={deRenglon(renglonAjustado.clave)}
          contar={ajustando?.contar}
          onGuardado={() => {
            setAjustando(null)
            setAviso(null)
          }}
        />
      )}
    </div>
  )
}

function FilaDeExistencia({ r, enCola, onAjustar }: { r: RenglonMostrado; enCola: Captura[]; onAjustar: () => void }) {
  return (
    <li className="flex min-h-16 items-center gap-3 px-4 py-2" data-testid="existencia-fila" data-estado={r.estado}>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium" data-testid="existencia-titulo">
          {tituloDeRenglon(r)}
        </span>
        {enCola.length > 0 ? (
          <span className="block truncate text-xs font-semibold text-terracota-700" data-testid="existencia-guardando">
            Guardando {enCola.map(textoDeCambio).join(', ')}…
          </span>
        ) : (
          <span className="block truncate text-xs text-barro">{textoUltimoConteo(r.ultimoConteo)}</span>
        )}
      </span>
      <span className="w-32 text-right text-sm tabular-nums" data-testid="existencia-cantidad">
        {r.disponible === null ? '—' : textoDeCantidad(r.disponible, r.unidad)}
        {r.minimo !== null && <span className="block text-xs text-barro">Mín. {r.minimo}</span>}
      </span>
      <span className={`w-28 rounded-full px-2.5 py-0.5 text-center text-xs font-semibold ${COLOR_DE_ESTADO[r.estado]}`} data-testid="existencia-estado">
        {TEXTO_DE_ESTADO[r.estado]}
      </span>
      <button
        type="button"
        onClick={onAjustar}
        className={`${atajo} min-h-11 w-24`}
        aria-label={`${r.estado === 'sin-contar' ? 'Contar' : 'Ajustar'} ${tituloDeRenglon(r)}`}
        data-testid="existencia-ajustar"
      >
        {r.estado === 'sin-contar' ? 'Contar' : 'Ajustar'}
      </button>
    </li>
  )
}

