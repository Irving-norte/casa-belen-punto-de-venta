import { ES_QA, PREFIJO_ALMACENAMIENTO } from '../entorno'
import { avisoDeApartado, grupoDeEntrega, msAFecha } from '../dominio/apartados'
import type { Apartado } from '../dominio/tipos'

/**
 * Notificaciones de la tablet para los apartados: una por apartado, con su
 * título y los días que faltan para la entrega. Salen en el panel de Android y
 * en la pantalla de inicio, aunque la persona esté en otra pantalla o en otra
 * app. Son solo un recordatorio: se calculan de los apartados ya guardados y no
 * leen ni cambian ventas, pagos ni el corte.
 */

export type PermisoAvisos = 'no-disponible' | 'pendiente' | 'concedido' | 'bloqueado'

export function permisoAvisos(): PermisoAvisos {
  if (typeof Notification === 'undefined') return 'no-disponible'
  const p = Notification.permission
  return p === 'granted' ? 'concedido' : p === 'denied' ? 'bloqueado' : 'pendiente'
}

// Quien muestre el estado del permiso se entera cuando cambia.
const oyentes = new Set<() => void>()
export const alCambiarPermiso = (oyente: () => void) => {
  oyentes.add(oyente)
  return () => void oyentes.delete(oyente)
}

/** Android solo deja pedir el permiso tras un toque: llamar desde un botón. */
export async function pedirPermisoAvisos(): Promise<PermisoAvisos> {
  if (permisoAvisos() === 'no-disponible') return 'no-disponible'
  try {
    await Notification.requestPermission()
  } catch {
    // Navegadores viejos con otra firma: se revisa el estado de todos modos.
  }
  oyentes.forEach((o) => o())
  return permisoAvisos()
}

const etiquetaDe = (apartadoId: string) => `apartado-${apartadoId}`

function rutaDe(apartadoId: string): string {
  return `#/apartados/${apartadoId}`
}

/** El service worker de la app, esperando (poco) a que termine de activarse si es su primer arranque. */
async function registro(): Promise<ServiceWorkerRegistration | undefined> {
  try {
    const sw = await navigator.serviceWorker?.getRegistration()
    if (!sw || sw.active) return sw
    const espera = new Promise<undefined>((resolver) => window.setTimeout(resolver, 4000))
    return await Promise.race([navigator.serviceWorker.ready, espera])
  } catch {
    return undefined
  }
}

/**
 * Muestra (o actualiza, porque la etiqueta es la del apartado) la notificación
 * de un apartado. Devuelve false si no hay permiso o el navegador no pudo.
 */
export async function enviarAviso(apartado: Pick<Apartado, 'id' | 'titulo' | 'fechaEntrega'>, ahora = Date.now()): Promise<boolean> {
  if (permisoAvisos() !== 'concedido') return false
  const { titulo, cuerpo } = avisoDeApartado(apartado, ahora)
  const opciones: NotificationOptions = {
    body: cuerpo,
    tag: etiquetaDe(apartado.id),
    icon: `${import.meta.env.BASE_URL}icons/icon-192.png`,
    lang: 'es-MX',
    data: { ruta: rutaDe(apartado.id) },
  }
  const titulado = ES_QA ? `[QA] ${titulo}` : titulo
  try {
    const sw = await registro()
    if (sw) {
      await sw.showNotification(titulado, opciones)
      return true
    }
    // Sin service worker (escritorio o pruebas): la notificación directa.
    const n = new Notification(titulado, opciones)
    n.onclick = () => {
      window.focus()
      window.location.hash = rutaDe(apartado.id)
      n.close()
    }
    return true
  } catch {
    // En Android `new Notification` no existe: solo vale la del service worker.
    return false
  }
}

/**
 * Quita de la tablet las notificaciones de los apartados que ya se entregaron o
 * cancelaron. Solo cierra las de apartados que se sabe cerrados: uno recién
 * guardado puede no estar todavía en la lista que se está mirando.
 */
export async function retirarAvisosCerrados(cerrados: Set<string>): Promise<void> {
  if (permisoAvisos() !== 'concedido') return
  try {
    const sw = await registro()
    if (!sw) return
    for (const n of await sw.getNotifications()) {
      const id = n.tag?.startsWith('apartado-') ? n.tag.slice('apartado-'.length) : null
      if (id && cerrados.has(id)) n.close()
    }
  } catch {
    // Quedarse una notificación de más no afecta nada.
  }
}

// ---------- Recordatorio diario ----------

const CLAVE_ENVIADOS = `${PREFIJO_ALMACENAMIENTO}:avisos-apartados-enviados`
/** Por apartado: «día|fecha de entrega» del último aviso. */
type Enviados = Record<string, string>
const huella = (dia: string, entrega: number) => `${dia}|${entrega}`
const diaDe = (valor: string | undefined) => valor?.split('|')[0]

function leerEnviados(): Enviados {
  try {
    const crudo = JSON.parse(localStorage.getItem(CLAVE_ENVIADOS) ?? '{}') as unknown
    return crudo && typeof crudo === 'object' && !Array.isArray(crudo) ? (crudo as Enviados) : {}
  } catch {
    return {}
  }
}

function marcarEnviado(avisados: Pick<Apartado, 'id' | 'fechaEntrega'>[], dia: string, abiertos?: Set<string>): void {
  try {
    const todos = leerEnviados()
    for (const a of avisados) todos[a.id] = huella(dia, a.fechaEntrega)
    // No se guardan apartados que ya no están abiertos.
    if (abiertos) for (const id of Object.keys(todos)) if (!abiertos.has(id)) delete todos[id]
    localStorage.setItem(CLAVE_ENVIADOS, JSON.stringify(todos))
  } catch {
    // Sin almacenamiento el recordatorio puede repetirse; no pasa nada más.
  }
}

/** Un aviso porque se guardó el apartado (o cambió su fecha): cuenta como el de hoy. */
export async function avisarApartadoGuardado(apartado: Pick<Apartado, 'id' | 'titulo' | 'fechaEntrega'>): Promise<void> {
  if (permisoAvisos() !== 'concedido') return
  const hoy = msAFecha(Date.now())
  // Ya se avisó hoy con esta misma fecha (p. ej. el recordatorio acaba de salir): no se repite.
  if (leerEnviados()[apartado.id] === huella(hoy, apartado.fechaEntrega)) return
  // Se marca antes de enviar: dos pantallas no lo repiten.
  marcarEnviado([apartado], hoy)
  await enviarAviso(apartado)
}

/**
 * Una vez al día, un aviso por cada apartado abierto que se entrega pronto o ya
 * se venció (hoy, esta semana o vencido). Los que faltan más de una semana solo
 * avisan al guardarse, para no llenar el panel de la tablet.
 */
export async function recordarEntregasDeHoy(apartados: Apartado[], ahora = Date.now()): Promise<number> {
  if (permisoAvisos() !== 'concedido') return 0
  const hoy = msAFecha(ahora)
  const abiertos = apartados.filter((a) => a.estado === 'abierto')
  const enviados = leerEnviados()
  const pendientes = abiertos
    .filter((a) => grupoDeEntrega(a.fechaEntrega, ahora) !== 'despues' && diaDe(enviados[a.id]) !== hoy)
    .sort((a, b) => a.fechaEntrega - b.fechaEntrega || a.folio - b.folio)
  if (pendientes.length === 0) return 0
  marcarEnviado(pendientes, hoy, new Set(abiertos.map((a) => a.id)))
  for (const a of pendientes) await enviarAviso(a, ahora)
  return pendientes.length
}
