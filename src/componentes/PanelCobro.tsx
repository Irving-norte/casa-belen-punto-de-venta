import { useState } from 'react'
import { Modal } from './Modal'
import { TecladoMonto, textoACentavos } from './TecladoMonto'
import {
  botonPrimario,
  botonSecundario,
  campoTexto,
  enlace,
  enlacePeligro,
  mensajeExito,
  opcion,
  tarjeta,
  textoError,
} from './estilos'
import type { FormaPago, LineaVenta, Pago, TipoCliente } from '../lib/dominio/tipos'
import { formatear } from '../lib/dominio/dinero'
import { subtotal } from '../lib/dominio/carrito'
import {
  NOMBRE_FORMA,
  estaPagado,
  pendiente,
  quitarPago,
  registrarPago,
  type EstadoCobro,
} from '../lib/dominio/pagos'

const FORMAS: FormaPago[] = ['efectivo', 'tarjeta', 'transferencia']
const BILLETES = [50, 100, 200, 500, 1000]

interface Props {
  lineas: LineaVenta[]
  tipoCliente: TipoCliente
  total: number
  pagos: Pago[]
  cambio: number
  onCobro: (pagos: Pago[], cambio: number) => void
  /** Pagos del principio que no se pueden quitar (el anticipo de un apartado). */
  pagosFijos?: number
  guardando: boolean
  error: string | null
  onTerminar: () => void
  textoTerminar?: string
  /** «Volver» cuando no hay pagos propios. */
  onVolver: () => void
  textoVolver?: string
  textoVolverConPagos?: string
  /** Lo que dice la confirmación al volver con pagos ya registrados. */
  textoReabrir?: string
  /** Se confirmó volver con pagos registrados: quien llama los quita y sale. */
  onReabrir: () => void
}

/**
 * El cobro de una venta (resumen + pagos). Lo usan Cobrar (ventas normales) y
 * la entrega de un apartado; cada uno decide dónde viven los pagos y qué pasa
 * al terminar.
 */
export function PanelCobro({
  lineas,
  tipoCliente,
  total,
  pagos,
  cambio,
  onCobro,
  pagosFijos = 0,
  guardando,
  error: errorExterno,
  onTerminar,
  textoTerminar = 'Terminar venta',
  onVolver,
  textoVolver = 'Volver a la venta',
  textoVolverConPagos = 'Reabrir la venta',
  textoReabrir,
  onReabrir,
}: Props) {
  const cobro: EstadoCobro = { total, pagos, cambio }
  const setCobro = (c: EstadoCobro) => onCobro(c.pagos, c.cambio)
  const propios = pagos.length - pagosFijos
  const [reabriendo, setReabriendo] = useState(false)
  const [forma, setForma] = useState<FormaPago>('efectivo')
  const [monto, setMonto] = useState('')
  const [referencia, setReferencia] = useState('')
  const [errorLocal, setErrorLocal] = useState<string | null>(null)
  const error = errorLocal ?? errorExterno

  const falta = pendiente(cobro)
  const pagado = estaPagado(cobro)

  function agregarPago() {
    const centavos = textoACentavos(monto) ?? falta // vacío = el monto exacto
    try {
      setCobro(registrarPago(cobro, forma, centavos, referencia))
      setMonto('')
      setReferencia('')
      setErrorLocal(null)
    } catch (e) {
      setErrorLocal(e instanceof Error ? e.message : 'No se pudo registrar el pago')
    }
  }

  // Con pagos registrados la venta está bloqueada: para cambiar algo hay que
  // reabrirla, lo que cancela esos pagos (con confirmación).
  function volver() {
    if (propios > 0) setReabriendo(true)
    else onVolver()
  }

  const atajos =
    forma === 'efectivo'
      ? [
          { texto: 'Exacto', valor: String(falta / 100) },
          ...BILLETES.filter((b) => b * 100 > falta)
            .slice(0, 4)
            .map((b) => ({ texto: formatear(b * 100), valor: String(b) })),
        ]
      : [{ texto: 'Lo que falta', valor: String(falta / 100) }]

  return (
    <div className="mx-auto grid h-full max-w-6xl gap-4 overflow-y-auto p-4 corto:gap-3 corto:p-3 md:grid-cols-[1fr_420px] corto:md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      {/* ---------- Resumen ---------- */}
      <section className={`${tarjeta} flex min-h-0 flex-col`}>
        <div className="mb-3 flex items-center justify-between">
          <h1 className="text-lg font-semibold">Cobrar</h1>
          <button type="button" onClick={volver} className={enlace}>
            ← {propios > 0 ? textoVolverConPagos : textoVolver}
          </button>
        </div>
        {tipoCliente === 'alumno' && <p className="mb-2 text-sm text-barro">Precios de alumno</p>}
        <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto text-sm">
          {lineas.map((l) => (
            <li key={`${l.productoId}-${l.variante ?? ''}-${l.precioUnitario}`} className="flex justify-between gap-2">
              <span>
                {l.cantidad} × {l.nombre}
                {l.variante && <span className="text-barro"> · {l.variante}</span>}
              </span>
              <span className="tabular-nums">{formatear(subtotal(l))}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-1 border-t border-linea pt-3">
          <Fila etiqueta="Total" valor={formatear(cobro.total)} grande testId="cobro-total" />
          {cobro.pagos.map((p, i) => (
            <div key={i} className="flex items-center justify-between text-sm" data-testid="pago-registrado" data-forma={p.forma}>
              <span>
                {NOMBRE_FORMA[p.forma]}
                {p.referencia && <span className="text-barro"> · {p.referencia}</span>}
                {i >= pagosFijos && (
                  <button
                    type="button"
                    onClick={() => setCobro(quitarPago(cobro, i))}
                    className={`ml-2 ${enlacePeligro}`}
                  >
                    Quitar
                  </button>
                )}
              </span>
              <span className="tabular-nums" data-testid="pago-monto">{formatear(p.monto)}</span>
            </div>
          ))}
          {!pagado && <Fila etiqueta="Falta" valor={formatear(falta)} testId="cobro-falta" />}
        </div>
      </section>

      {/* ---------- Pagos ---------- */}
      <section className={`${tarjeta} corto:p-3`}>
        {pagado ? (
          <div className="flex h-full flex-col justify-center gap-5 text-center">
            {cobro.cambio > 0 ? (
              <div>
                <p className="text-sm text-barro">Cambio a entregar</p>
                <p className="text-5xl font-semibold text-terracota-600 tabular-nums" data-testid="cambio">
                  {formatear(cobro.cambio)}
                </p>
              </div>
            ) : (
              <p className={mensajeExito}>Pago completo</p>
            )}
            <button
              type="button"
              disabled={guardando}
              onClick={onTerminar}
              className={`${botonPrimario} w-full text-lg`}
            >
              {textoTerminar}
            </button>
            {error && <p className={textoError} role="alert">{error}</p>}
          </div>
        ) : (
          <div className="space-y-3 corto:space-y-2">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pago">
              {FORMAS.map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={forma === f}
                  onClick={() => {
                    setForma(f)
                    setMonto('')
                    setErrorLocal(null)
                  }}
                  className={'rounded-xl py-3 text-sm corto:py-2 ' + opcion(forma === f)}
                >
                  {NOMBRE_FORMA[f]}
                </button>
              ))}
            </div>

            <TecladoMonto
              valor={monto}
              onChange={(v) => {
                setMonto(v)
                setErrorLocal(null)
              }}
              etiqueta={forma === 'efectivo' ? 'Recibido (vacío = exacto)' : 'Monto (vacío = lo que falta)'}
              atajos={atajos}
            />

            {forma !== 'efectivo' && (
              <input
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
                placeholder="Referencia o últimos 4 dígitos (opcional)"
                className={campoTexto}
              />
            )}

            {error && <p className={textoError} role="alert">{error}</p>}

            <button type="button" onClick={agregarPago} className={`${botonPrimario} w-full corto:py-3`}>
              Registrar pago en {NOMBRE_FORMA[forma].toLowerCase()}
            </button>
            {propios > 0 && (
              <p className="text-center text-xs text-barro">
                Para pago mixto, registra el siguiente pago con otra forma.
              </p>
            )}
            <button type="button" onClick={volver} className={`${botonSecundario} w-full md:hidden`}>
              {propios > 0 ? textoVolverConPagos : textoVolver}
            </button>
          </div>
        )}
      </section>

      {reabriendo && (
        <Modal titulo="¿Reabrir la venta?" onCerrar={() => setReabriendo(false)}>
          <div className="space-y-3 text-sm">
            <p>
              {textoReabrir ??
                `Para cambiar los productos hay que cancelar los ${propios} pago(s) ya registrados. Después se vuelve a cobrar.`}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button type="button" className={botonSecundario} onClick={() => setReabriendo(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className={botonPrimario}
                onClick={() => {
                  setReabriendo(false)
                  onReabrir()
                }}
              >
                Sí, reabrir
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Fila({
  etiqueta,
  valor,
  grande,
  testId,
}: {
  etiqueta: string
  valor: string
  grande?: boolean
  testId?: string
}) {
  return (
    <div className="flex items-baseline justify-between">
      <span className={grande ? 'font-semibold' : 'text-sm text-barro'}>{etiqueta}</span>
      <span className={(grande ? 'text-2xl font-semibold' : 'text-sm') + ' tabular-nums'} data-testid={testId}>
        {valor}
      </span>
    </div>
  )
}
