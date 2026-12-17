import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TecladoMonto, textoACentavos } from '../../componentes/TecladoMonto'
import {
  botonPrimario,
  botonSecundario,
  campoTexto,
  opcion,
  tarjeta,
  textoError,
} from '../../componentes/estilos'
import type { FormaPago } from '../../lib/dominio/tipos'
import {
  FORMAS_ABONO,
  MAX_DESCRIPCION,
  enDias,
  fechaAMs,
  fechaEntregaCorta,
  msAFecha,
  telefonoValido,
} from '../../lib/dominio/apartados'
import { formatear } from '../../lib/dominio/dinero'
import { NOMBRE_FORMA } from '../../lib/dominio/pagos'
import { crearApartado } from '../../lib/db/apartados.repo'
import { avisarApartadoGuardado } from '../../lib/avisos/notificaciones'

const ATAJOS_FECHA = [
  { texto: 'Mañana', dias: 1 },
  { texto: 'En 3 días', dias: 3 },
  { texto: 'En 1 semana', dias: 7 },
]

/** Alta de un apartado en tres pasos: el pedido, el cliente y el anticipo con la fecha de entrega. */
export default function NuevoApartado() {
  const navegar = useNavigate()
  const [paso, setPaso] = useState<1 | 2 | 3>(1)
  const [titulo, setTitulo] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [precio, setPrecio] = useState('')
  const [cliente, setCliente] = useState('')
  const [telefono, setTelefono] = useState('')
  const [forma, setForma] = useState<FormaPago>('efectivo')
  const [monto, setMonto] = useState('')
  const [referencia, setReferencia] = useState('')
  const [fecha, setFecha] = useState<number | null>(null)
  const [eligiendoFecha, setEligiendoFecha] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const centavosPrecio = textoACentavos(precio)
  const precioInvalido = precio.trim() !== '' && (centavosPrecio == null || centavosPrecio <= 0)
  const tel = telefonoValido(telefono)
  const centavosAnticipo = textoACentavos(monto)

  const paso1Listo = titulo.trim() !== '' && !precioInvalido
  const paso2Listo = cliente.trim() !== '' && tel !== undefined
  const anticipoPasado = centavosPrecio != null && centavosAnticipo != null && centavosAnticipo > centavosPrecio
  const paso3Listo = centavosAnticipo != null && centavosAnticipo > 0 && fecha != null && !anticipoPasado

  async function registrar() {
    if (centavosAnticipo == null || fecha == null) return
    setGuardando(true)
    setError(null)
    try {
      const { apartado } = await crearApartado({
        titulo,
        descripcion,
        ...(centavosPrecio ? { precioAcordado: centavosPrecio } : {}),
        cliente,
        telefono,
        fechaEntrega: fecha,
        anticipo: { forma, monto: centavosAnticipo, referencia },
      })
      void avisarApartadoGuardado(apartado)
      navegar(`/apartados/${apartado.id}`, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el apartado')
      setGuardando(false)
    }
  }

  return (
    <div className="mx-auto h-full max-w-3xl overflow-y-auto p-4 corto:p-3">
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Nuevo apartado</h1>
        <p className="text-sm text-barro" data-testid="apartado-paso">
          Paso {paso} de 3
        </p>
      </div>

      <section className={`${tarjeta} space-y-3`}>
        {paso === 1 && (
          <>
            <h2 className="text-lg font-semibold">1. El pedido</h2>
            <label className="block text-sm">
              <span className="text-barro">¿Qué pidió?</span>
              <input
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ej. 20 velas de boda con moño"
                className={`${campoTexto} mt-1`}
                maxLength={80}
                autoFocus
                data-testid="apartado-titulo"
              />
            </label>
            <label className="block text-sm">
              <span className="text-barro">
                Detalles (opcional · {descripcion.length}/{MAX_DESCRIPCION})
              </span>
              <textarea
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value.slice(0, MAX_DESCRIPCION))}
                rows={2}
                placeholder="Aroma, color, dedicatoria…"
                className={`${campoTexto} mt-1 resize-none`}
                data-testid="apartado-descripcion"
              />
            </label>
            <label className="block text-sm">
              <span className="text-barro">Precio acordado en pesos (opcional: se puede fijar al entregar)</span>
              <input
                value={precio}
                onChange={(e) => setPrecio(e.target.value)}
                inputMode="decimal"
                placeholder="$0.00"
                aria-invalid={precioInvalido}
                className={`${campoTexto} mt-1`}
                data-testid="apartado-precio"
              />
            </label>
          </>
        )}

        {paso === 2 && (
          <>
            <h2 className="text-lg font-semibold">2. El cliente</h2>
            <label className="block text-sm">
              <span className="text-barro">Nombre</span>
              <input
                value={cliente}
                onChange={(e) => setCliente(e.target.value)}
                className={`${campoTexto} mt-1`}
                maxLength={80}
                autoFocus
                data-testid="apartado-cliente"
              />
            </label>
            <label className="block text-sm">
              <span className="text-barro">Teléfono de 10 dígitos (opcional)</span>
              <input
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                inputMode="tel"
                autoComplete="off"
                aria-invalid={tel === undefined}
                className={`${campoTexto} mt-1`}
                data-testid="apartado-telefono"
              />
            </label>
            {tel === undefined && (
              <p className={textoError} role="alert">
                El teléfono debe tener 10 dígitos.
              </p>
            )}
            <p className="text-xs text-barro">El teléfono solo se guarda en la pestaña «Apartados» de la hoja.</p>
          </>
        )}

        {paso === 3 && (
          <>
            <h2 className="text-lg font-semibold">3. Anticipo y entrega</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pago del anticipo">
                  {FORMAS_ABONO.map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={forma === f}
                      onClick={() => setForma(f)}
                      className={'rounded-xl py-3 text-sm corto:py-2 ' + opcion(forma === f)}
                    >
                      {NOMBRE_FORMA[f]}
                    </button>
                  ))}
                </div>
                <TecladoMonto valor={monto} onChange={(v) => { setMonto(v); setError(null) }} etiqueta="Anticipo recibido" />
                {forma !== 'efectivo' && (
                  <input
                    value={referencia}
                    onChange={(e) => setReferencia(e.target.value)}
                    placeholder="Referencia o últimos 4 dígitos (opcional)"
                    className={campoTexto}
                  />
                )}
              </div>

              <div className="space-y-3">
                <div>
                  <p className="mb-1 text-sm text-barro">Fecha de entrega</p>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Fecha de entrega">
                    {ATAJOS_FECHA.map((a) => {
                      const valor = enDias(a.dias)
                      return (
                        <button
                          key={a.texto}
                          type="button"
                          role="radio"
                          aria-checked={fecha === valor && !eligiendoFecha}
                          onClick={() => {
                            setFecha(valor)
                            setEligiendoFecha(false)
                          }}
                          className={'rounded-xl px-4 py-2.5 text-sm ' + opcion(fecha === valor && !eligiendoFecha)}
                        >
                          {a.texto}
                        </button>
                      )
                    })}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={eligiendoFecha}
                      onClick={() => setEligiendoFecha(true)}
                      className={'rounded-xl px-4 py-2.5 text-sm ' + opcion(eligiendoFecha)}
                    >
                      Elegir…
                    </button>
                  </div>
                  {eligiendoFecha && (
                    <input
                      type="date"
                      min={msAFecha(Date.now())}
                      value={fecha ? msAFecha(fecha) : ''}
                      onChange={(e) => setFecha(fechaAMs(e.target.value))}
                      aria-label="Día de entrega"
                      className={`${campoTexto} mt-2`}
                      data-testid="apartado-fecha"
                    />
                  )}
                </div>

                <dl className="space-y-1 rounded-xl bg-manteca p-3 text-sm" data-testid="apartado-resumen">
                  <Dato etiqueta="Pedido" valor={titulo.trim()} />
                  <Dato etiqueta="Cliente" valor={cliente.trim()} />
                  {centavosPrecio ? <Dato etiqueta="Precio acordado" valor={formatear(centavosPrecio)} /> : null}
                  <Dato etiqueta="Anticipo" valor={centavosAnticipo ? `${formatear(centavosAnticipo)} · ${NOMBRE_FORMA[forma]}` : '—'} />
                  {centavosPrecio && centavosAnticipo && !anticipoPasado ? (
                    <Dato etiqueta="Saldo" valor={formatear(centavosPrecio - centavosAnticipo)} />
                  ) : null}
                  <Dato etiqueta="Entrega" valor={fecha ? fechaEntregaCorta(fecha) : '—'} />
                </dl>
                {anticipoPasado && (
                  <p className={textoError} role="alert">
                    El anticipo no puede ser mayor al precio acordado.
                  </p>
                )}
              </div>
            </div>
          </>
        )}

        {error && (
          <p className={textoError} role="alert" data-testid="apartado-error">
            {error}
          </p>
        )}

        <div className="flex justify-between gap-2 pt-1">
          {paso === 1 ? (
            <button type="button" className={botonSecundario} onClick={() => navegar('/apartados')}>
              Cancelar
            </button>
          ) : (
            <button type="button" className={botonSecundario} onClick={() => setPaso((p) => (p - 1) as 1 | 2)}>
              ← Atrás
            </button>
          )}
          {paso < 3 ? (
            <button
              type="button"
              className={botonPrimario}
              disabled={paso === 1 ? !paso1Listo : !paso2Listo}
              onClick={() => setPaso((p) => (p + 1) as 2 | 3)}
              data-testid="apartado-siguiente"
            >
              Siguiente →
            </button>
          ) : (
            <button
              type="button"
              className={botonPrimario}
              disabled={!paso3Listo || guardando}
              onClick={registrar}
              data-testid="apartado-registrar"
            >
              Registrar apartado
            </button>
          )}
        </div>
      </section>
    </div>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-barro">{etiqueta}</dt>
      <dd className="truncate text-right font-medium">{valor || '—'}</dd>
    </div>
  )
}
