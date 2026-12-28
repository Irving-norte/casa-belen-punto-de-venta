import { conCapturas, type Captura } from '../dominio/colaDeExistencias'
import { db } from './db'
import { CLAVES_HOJA } from './hoja.repo'

/** La cola de Existencias (un registro en `meta`, así sobrevive a cerrar la app). */

export async function leerCola(): Promise<Captura[]> {
  return ((await db.meta.get(CLAVES_HOJA.cola))?.valor as Captura[] | undefined) ?? []
}

async function cambiarCola(cambiar: (cola: Captura[]) => Captura[]): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    await db.meta.put({ clave: CLAVES_HOJA.cola, valor: cambiar(await leerCola()) })
  })
}

export const encolar = (nuevas: Captura[]) => cambiarCola((cola) => conCapturas(cola, nuevas))

export const quitarDeLaCola = (ids: ReadonlySet<string>) => cambiarCola((cola) => cola.filter((c) => !ids.has(c.id)))

export const rechazarEnLaCola = (rechazos: ReadonlyMap<string, NonNullable<Captura['rechazo']>>) =>
  cambiarCola((cola) => cola.map((c) => (rechazos.has(c.id) ? { ...c, rechazo: rechazos.get(c.id)! } : c)))

export const reintentarDeLaCola = (id: string) =>
  cambiarCola((cola) => cola.map((c) => (c.id === id ? { ...c, rechazo: undefined } : c)))
