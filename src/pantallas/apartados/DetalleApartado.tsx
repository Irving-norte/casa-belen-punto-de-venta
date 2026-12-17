import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ActivarAvisos } from '../../componentes/ActivarAvisos'
import { Modal } from '../../componentes/Modal'
import { TecladoMonto, textoACentavos } from '../../componentes/TecladoMonto'
import { IconoImpresora } from '../../componentes/IconoImpresora'
import { PanelImpresora } from '../../componentes/PanelImpresora'
import {
  botonPeligro,
  botonPrimario,
  botonSecundario,
  botonTerciario,
  campoTexto,
  mensajeAviso,
  mensajeNeutro,
  opcion,
  tarjeta,
  textoError,
} from '../../componentes/estilos'
import type { Apartado, FormaPago } from '../../lib/dominio/tipos'
import {
  FORMAS_ABONO,
  anticipos,
  fechaAMs,
  fechaEntregaCorta,
  folioApartado,
  msAFecha,
  saldoDe,
  textoProduccion,
} from '../../lib/dominio/apartados'
import { formatear } from '../../lib/dominio/dinero'
import { NOMBRE_FORMA } from '../../lib/dominio/pagos'
import { renglonesComprobante } from '../../lib/dominio/ticket'
import {
  agregarAbono,
  cambiarFechaEntrega,
  cancelarApartado,
  marcarComprobanteImpreso,
} from '../../lib/db/apartados.repo'
import { avisarApartadoGuardado } from '../../lib/avisos/notificaciones'
import { useApartado } from '../../lib/hooks/useCaja'
import { useImpresora } from '../../lib/hooks/impresora'
import { bytesTicket } from '../../lib/impresora/escpos'
import { imprimir, leerEstado, mensajeDeError } from '../../lib/impresora/impresora'
import { formatearFechaHora, formatearHora } from '../../lib/formato'
import { VistaTicket } from '../Ticket'
import { PrecioApartado } from './PrecioApartado'

type Dialogo = 'abono' | 'precio' | 'fecha' | 'cancelar' | null

export default function DetalleApartado() {
  const { id } = useParams()
  const datos = useApartado(id)
  const navegar = useNavigate()
  const { soporte, revisada, elegida, ocupada, ajustes } = useImpresora()
  const [dialogo, setDialogo] = useState<Dialogo>(null)
  const [panel, setPanel] = useState<'ajustes' | 'para-imprimir' | null>(null)
  const [errorImpresion, setErrorImpresion] = useState<string | null>(null)

  if (datos === undefined) return null
  if (datos === null) return <p className="p-10 text-center text-barro">No se encontró este apartado.</p>

  const { apartado, abonos } = datos
  const abierto = apartado.estado === 'abierto'
  const dejado = anticipos(abonos)
  const saldo = saldoDe(apartado, abonos)
  const produccion = abierto ? textoProduccion(apartado.produccion) : null
  const sinSoporte = !soporte.serial && !soporte.ble

  async function imprimirComprobante() {
    setErrorImpresion(null)
    const { elegida, ajustes } = leerEstado()
    if (!elegida) return setPanel('para-imprimir')
    try {
      await imprimir(bytesTicket(renglonesComprobante(apartado, abonos, ajustes), ajustes))
      await marcarComprobanteImpreso(apartado.id)
    } catch (e) {
      setErrorImpresion(mensajeDeError(e))
    }
  }

  return (
    <div className="mx-auto grid h-full max-w-5xl gap-4 overflow-y-auto p-4 corto:gap-3 corto:p-3 md:grid-cols-2">
      <section className={`${tarjeta} space-y-3 self-start`}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm text-barro" data-testid="apartado-folio">
              {folioApartado(apartado.folio)} · {formatearFechaHora(apartado.creadoEn)}
            </p>
            <h1 className="text-xl font-semibold" data-testid="apartado-titulo-detalle">
              {apartado.titulo}
            </h1>
            {apartado.descripcion && <p className="text-sm text-barro">{apartado.descripcion}</p>}
          </div>
          <Link to="/apartados" className="shrink-0 text-sm text-terracota-700 hover:underline">
            ← Apartados
          </Link>
        </div>

        <dl className="space-y-1 text-sm">
          <Fila etiqueta="Cliente" valor={apartado.cliente} />
          {apartado.telefono && <Fila etiqueta="Teléfono" valor={apartado.telefono} />}
          <Fila etiqueta="Entrega" valor={fechaEntregaCorta(apartado.fechaEntrega)} testId="apartado-entrega" />
          <Fila etiqueta="Precio acordado" valor={apartado.precioAcordado != null ? formatear(apartado.precioAcordado) : 'Sin fijar'} testId="apartado-precio-detalle" />
          <Fila etiqueta="Ha dejado" valor={formatear(dejado)} fuerte testId="apartado-dejado" />
          <Fila etiqueta="Saldo" valor={saldo != null ? formatear(saldo) : '—'} fuerte testId="apartado-saldo" />
        </dl>

        {produccion && (
          <p
            className={apartado.produccion === 'listo' ? 'rounded-xl bg-salvia-100 px-4 py-2 text-sm font-semibold text-salvia-800' : mensajeAviso}
            data-testid="apartado-produccion"
          >
            {produccion}
          </p>
        )}
        {apartado.estado === 'entregado' && (
          <p className={mensajeNeutro} data-testid="apartado-entregado">
            Entregado {apartado.entregadoEn ? formatearFechaHora(apartado.entregadoEn) : ''}.{' '}
            {apartado.ventaId && (
              <Link to={`/venta/${apartado.ventaId}`} className="font-semibold text-terracota-700 underline">
                Ver el ticket
              </Link>
            )}
          </p>
        )}
        {apartado.estado === 'cancelado' && (
          <p className={mensajeAviso} data-testid="apartado-cancelado">
            Cancelado: {apartado.motivoCancelacion}. El anticipo de {formatear(dejado)} se quedó en el negocio.
          </p>
        )}

        <div>
          <h2 className="mb-1 text-sm font-semibold text-barro">Lo que ha dejado</h2>
          <ul className="divide-y divide-linea rounded-xl border border-linea text-sm" data-testid="apartado-abonos">
            {abonos.map((a, i) => (
              <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2" data-testid="apartado-abono">
                <span>
                  {i === 0 ? 'Anticipo' : 'Abono'} · {NOMBRE_FORMA[a.forma]}
                  {a.referencia && <span className="text-barro"> · {a.referencia}</span>}
                  <span className="text-barro"> · {formatearHora(a.creadoEn)}</span>
                </span>
                <span className="tabular-nums">{formatear(a.monto)}</span>
              </li>
            ))}
          </ul>
        </div>

        {abierto && (
          <div className="space-y-2">
            <button
              type="button"
              className={`${botonPrimario} w-full`}
              onClick={() => navegar(`/apartados/${apartado.id}/entregar`)}
              data-testid="apartado-entregar"
            >
              Entregar y cobrar saldo
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={botonSecundario} onClick={() => setDialogo('abono')} data-testid="apartado-abonar">
                Agregar abono
              </button>
              <button type="button" className={botonSecundario} onClick={() => setDialogo('precio')} data-testid="apartado-cambiar-precio">
                {apartado.precioAcordado != null ? 'Cambiar precio' : 'Fijar precio'}
              </button>
              <button type="button" className={botonSecundario} onClick={() => setDialogo('fecha')}>
                Cambiar fecha
              </button>
              <button
                type="button"
                className="rounded-xl border border-linea bg-vela px-5 py-3.5 text-base font-semibold text-peligro-600 hover:bg-peligro-50 active:bg-peligro-50"
                onClick={() => setDialogo('cancelar')}
                data-testid="apartado-cancelar"
              >
                Cancelar apartado
              </button>
            </div>
          </div>
        )}
      </section>

      <section className={`${tarjeta} space-y-3 self-start`}>
        {abierto && <ActivarAvisos alActivar={() => void avisarApartadoGuardado(apartado)} />}
        <button
          type="button"
          onClick={imprimirComprobante}
          disabled={sinSoporte || !revisada || ocupada}
          className={`${botonPrimario} flex w-full items-center justify-center gap-2`}
          data-testid="apartado-imprimir"
        >
          <IconoImpresora />
          {ocupada ? 'Imprimiendo…' : apartado.comprobanteImpresoEn ? 'Imprimir comprobante de nuevo' : 'Imprimir comprobante'}
        </button>
        {apartado.comprobanteImpresoEn && (
          <p className="text-center text-xs font-semibold text-salvia-800" data-testid="apartado-impreso">
            Comprobante impreso a las {formatearHora(apartado.comprobanteImpresoEn)}
          </p>
        )}
        {errorImpresion && (
          <p className={textoError} role="alert" data-testid="apartado-error-impresion">
            {errorImpresion}
          </p>
        )}
        {sinSoporte ? (
          <p className={mensajeAviso}>Este navegador no puede usar impresoras Bluetooth. Abre la app en Google Chrome de la tablet.</p>
        ) : (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-barro">
              Impresora: {elegida ? <span className="text-espresso">{elegida.nombre}</span> : 'sin conectar'}
            </span>
            <button type="button" onClick={() => setPanel('ajustes')} className={botonTerciario}>
              {elegida ? 'Cambiar o probar' : 'Conectar'}
            </button>
          </div>
        )}
        <p className="text-sm text-barro">Así saldrá el comprobante</p>
        <VistaTicket renglones={renglonesComprobante(apartado, abonos, ajustes)} />
      </section>

      {dialogo === 'abono' && <DialogoAbono apartadoId={apartado.id} saldo={saldo} onCerrar={() => setDialogo(null)} />}
      {dialogo === 'precio' && (
        <Modal titulo={apartado.precioAcordado != null ? 'Cambiar precio' : 'Fijar precio'} onCerrar={() => setDialogo(null)}>
          <PrecioApartado
            apartadoId={apartado.id}
            inicial={apartado.precioAcordado}
            dejado={dejado}
            onListo={() => setDialogo(null)}
            onCancelar={() => setDialogo(null)}
          />
        </Modal>
      )}
      {dialogo === 'fecha' && <DialogoFecha apartado={apartado} onCerrar={() => setDialogo(null)} />}
      {dialogo === 'cancelar' && <DialogoCancelar apartadoId={apartado.id} dejado={dejado} onCerrar={() => setDialogo(null)} />}

      {panel && (
        <PanelImpresora
          onCerrar={() => setPanel(null)}
          aviso={panel === 'para-imprimir' ? 'Conecta la impresora para imprimir el comprobante.' : undefined}
          onConectada={
            panel === 'para-imprimir'
              ? () => {
                  setPanel(null)
                  void imprimirComprobante()
                }
              : undefined
          }
        />
      )}
    </div>
  )
}

function Fila({ etiqueta, valor, fuerte, testId }: { etiqueta: string; valor: string; fuerte?: boolean; testId?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-barro">{etiqueta}</dt>
      <dd className={(fuerte ? 'font-semibold ' : '') + 'tabular-nums'} data-testid={testId}>
        {valor}
      </dd>
    </div>
  )
}

function DialogoAbono({ apartadoId, saldo, onCerrar }: { apartadoId: string; saldo: number | null; onCerrar: () => void }) {
  const [forma, setForma] = useState<FormaPago>('efectivo')
  const [monto, setMonto] = useState('')
  const [referencia, setReferencia] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const centavos = textoACentavos(monto)

  async function guardar() {
    if (centavos == null) return
    setGuardando(true)
    try {
      await agregarAbono(apartadoId, forma, centavos, referencia)
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el abono')
      setGuardando(false)
    }
  }

  return (
    <Modal titulo="Agregar abono" onCerrar={onCerrar}>
      <div className="space-y-3">
        {saldo != null && <p className="text-sm text-barro">Falta por pagar {formatear(saldo)}.</p>}
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pago del abono">
          {FORMAS_ABONO.map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={forma === f}
              onClick={() => setForma(f)}
              className={'rounded-xl py-3 text-sm ' + opcion(forma === f)}
            >
              {NOMBRE_FORMA[f]}
            </button>
          ))}
        </div>
        <TecladoMonto valor={monto} onChange={(v) => { setMonto(v); setError(null) }} etiqueta="Monto del abono" />
        {forma !== 'efectivo' && (
          <input
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            placeholder="Referencia o últimos 4 dígitos (opcional)"
            className={campoTexto}
          />
        )}
        {error && <p className={textoError} role="alert" data-testid="abono-error">{error}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={botonSecundario} onClick={onCerrar}>
            Cancelar
          </button>
          <button
            type="button"
            className={botonPrimario}
            disabled={centavos == null || centavos <= 0 || guardando}
            onClick={guardar}
            data-testid="abono-guardar"
          >
            Registrar abono
          </button>
        </div>
      </div>
    </Modal>
  )
}

function DialogoFecha({ apartado, onCerrar }: { apartado: Apartado; onCerrar: () => void }) {
  const [fecha, setFecha] = useState(msAFecha(apartado.fechaEntrega))
  const [error, setError] = useState<string | null>(null)
  const ms = fechaAMs(fecha)

  async function guardar() {
    if (ms == null) return
    try {
      await cambiarFechaEntrega(apartado.id, ms)
      // La notificación de la tablet se actualiza con la fecha nueva.
      void avisarApartadoGuardado({ ...apartado, fechaEntrega: ms })
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar la fecha')
    }
  }

  return (
    <Modal titulo="Cambiar fecha de entrega" onCerrar={onCerrar}>
      <div className="space-y-3">
        <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} aria-label="Día de entrega" className={campoTexto} />
        {error && <p className={textoError} role="alert">{error}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={botonSecundario} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={botonPrimario} disabled={ms == null} onClick={guardar}>
            Guardar fecha
          </button>
        </div>
      </div>
    </Modal>
  )
}

function DialogoCancelar({ apartadoId, dejado, onCerrar }: { apartadoId: string; dejado: number; onCerrar: () => void }) {
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  async function cancelar() {
    setGuardando(true)
    try {
      await cancelarApartado(apartadoId, motivo)
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cancelar el apartado')
      setGuardando(false)
    }
  }

  return (
    <Modal titulo="¿Cancelar el apartado?" onCerrar={onCerrar}>
      <div className="space-y-3 text-sm">
        <p className={mensajeAviso}>
          El anticipo de <strong>{formatear(dejado)}</strong> se queda en el negocio: no se devuelve y no sale dinero de la caja.
        </p>
        <label className="block">
          <span className="text-barro">Motivo de la cancelación</span>
          <input
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value)
              setError(null)
            }}
            className={`${campoTexto} mt-1`}
            maxLength={120}
            autoFocus
            data-testid="cancelar-motivo"
          />
        </label>
        {error && <p className={textoError} role="alert" data-testid="cancelar-error">{error}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={botonSecundario} onClick={onCerrar}>
            No cancelar
          </button>
          <button
            type="button"
            className={botonPeligro}
            disabled={motivo.trim() === '' || guardando}
            onClick={cancelar}
            data-testid="cancelar-confirmar"
          >
            Sí, cancelar
          </button>
        </div>
      </div>
    </Modal>
  )
}

