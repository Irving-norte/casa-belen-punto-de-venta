import { CATALOGO_ARRANQUE } from '../../data/catalogo'
import { leerCola, quitarDeLaCola, rechazarEnLaCola } from '../db/cola.repo'
import { db } from '../db/db'
import { contarPendientes, leerCatalogoDeHoja, leerVinculacion } from '../db/hoja.repo'
import { conteosQueYaNoValen, type Captura } from '../dominio/colaDeExistencias'
import { registrarExistencias } from './catalogo'
import { sincronizar } from './sincronizar'

export interface ResultadoDeEnvio {
  /** Lo que la hoja confirmó en esta vuelta. */
  guardadas: Captura[]
  /** Por qué quedó algo sin mandar (se reintenta); null si ya no queda nada. */
  espera: string | null
}

/** La hoja no acepta más por llamada. */
const POR_LLAMADA = 200

let enCurso: Promise<ResultadoDeEnvio> | null = null

/** El único que manda la cola: si ya está mandando, se espera ese envío. */
export function enviarCola(): Promise<ResultadoDeEnvio> {
  enCurso ??= enviar().finally(() => {
    enCurso = null
  })
  return enCurso
}

async function buscadorDeProductos() {
  const productos = (await leerCatalogoDeHoja())?.catalogo.productos ?? CATALOGO_ARRANQUE.productos
  const porId = new Map(productos.map((p) => [p.id, p]))
  return (id: string) => porId.get(id)
}

/** Aparta los conteos que ya no valen y dice si los demás tienen que esperar a las ventas. */
async function revisarConteos(capturas: Captura[]): Promise<{ capturas: Captura[]; esperanVentas: boolean }> {
  const conteos = capturas.filter((c) => c.cambio.tipo === 'conteo')
  if (!conteos.length) return { capturas, esperanVentas: false }
  // El conteo se compara contra lo que dice la hoja: primero tiene que tener las ventas de la tablet.
  if ((await contarPendientes()).ventas > 0) await sincronizar()
  const hayVentasPorSubir = (await contarPendientes()).ventas > 0

  const desde = Math.min(...conteos.map((c) => c.creadaEn))
  const ventas = await db.ventas.where('creadaEn').above(desde).toArray()
  const viejos = conteosQueYaNoValen(conteos, ventas, await buscadorDeProductos(), { hayVentasPorSubir })
  if (viejos.size) {
    await rechazarEnLaCola(new Map([...viejos].map(([id, motivo]) => [id, { motivo, recontar: true }])))
  }
  const quedan = capturas.filter((c) => !viejos.has(c.id))
  return { capturas: quedan, esperanVentas: hayVentasPorSubir && quedan.some((c) => c.cambio.tipo === 'conteo') }
}

async function enviar(): Promise<ResultadoDeEnvio> {
  const guardadas: Captura[] = []
  try {
    for (;;) {
      const url = (await leerVinculacion())?.url
      const porEnviar = (await leerCola()).filter((c) => c.url === url && !c.rechazo).slice(0, POR_LLAMADA)
      if (!porEnviar.length) return { guardadas, espera: null }
      if (!navigator.onLine) return { guardadas, espera: 'Sin internet.' }

      const { capturas, esperanVentas } = await revisarConteos(porEnviar)
      // Se detiene todo, no solo los conteos: mandar algo posterior cambiaría el orden.
      if (esperanVentas) return { guardadas, espera: 'Esperando a que suban las ventas a la hoja.' }
      if (!capturas.length) continue

      const r = await registrarExistencias({
        operaciones: capturas.flatMap(({ id, clave, cambio }) =>
          cambio.tipo === 'minimo' ? [] : [{ id, clave, ...cambio }],
        ),
        minimos: capturas.flatMap(({ clave, cambio }) =>
          cambio.tipo === 'minimo' ? [{ clave, minimo: cambio.minimo }] : [],
        ),
      })

      const aceptadas = capturas.filter((c) =>
        c.cambio.tipo === 'minimo' ? r.minimosAceptados.includes(c.clave) : r.operacionesAceptadas.includes(c.id),
      )
      const rechazos = new Map(
        capturas.flatMap((c) => {
          const rechazo = r.rechazados.find((x) =>
            c.cambio.tipo === 'minimo' ? x.tipo === 'minimo' && x.id === c.clave : x.tipo === 'operacion' && x.id === c.id,
          )
          return rechazo ? [[c.id, { motivo: `La hoja no lo registró: ${rechazo.motivo}`, recontar: false }] as const] : []
        }),
      )
      await quitarDeLaCola(new Set(aceptadas.map((c) => c.id)))
      if (rechazos.size) await rechazarEnLaCola(rechazos)
      guardadas.push(...aceptadas)
      if (!aceptadas.length && !rechazos.size) return { guardadas, espera: 'La hoja no confirmó el registro.' }
    }
  } catch (e) {
    // Sin señal, tiempo agotado, script viejo…: se queda en la cola y se reintenta igual.
    return { guardadas, espera: e instanceof Error ? e.message : 'No se pudo guardar en la hoja.' }
  }
}
