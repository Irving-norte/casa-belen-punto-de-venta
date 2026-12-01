const hora = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit' })
const fechaHora = new Intl.DateTimeFormat('es-MX', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

export const formatearHora = (ms: number) => hora.format(ms)
export const formatearFechaHora = (ms: number) => fechaHora.format(ms)

/** Para buscar sin importar acentos ni mayúsculas. */
export function normalizarBusqueda(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** «3:52 p. m.» */
export function horaCorta(ms: number): string {
  const d = new Date(ms)
  const h = d.getHours()
  return `${((h + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`
}

/** «hoy 3:52 p. m.», «ayer 9:05 p. m.» o «el 27 nov, 3:52 p. m.» */
export function momentoCorto(ms: number, ahora = Date.now()): string {
  const dia = (x: number) => new Date(x).toDateString()
  const ayer = new Date(ahora)
  ayer.setDate(ayer.getDate() - 1)
  if (dia(ms) === dia(ahora)) return `hoy ${horaCorta(ms)}`
  if (dia(ms) === dia(ayer.getTime())) return `ayer ${horaCorta(ms)}`
  const d = new Date(ms)
  return `el ${d.getDate()} ${MESES_CORTOS[d.getMonth()]}, ${horaCorta(ms)}`
}
