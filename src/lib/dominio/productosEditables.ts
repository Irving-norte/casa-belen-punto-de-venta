import type { Precio } from './tipos'
import { aCentavos, formatear } from './dinero'
import { normalizarBusqueda } from '../formato'
import type { ProductoAGuardar, ProductoDeHoja } from '../sincronizacion/protocolo'

/**
 * Editar productos desde la app (pantalla Catálogo). Las mismas reglas que
 * revisa el Apps Script (`guardarProductoDeLaApp` en apps-script/Codigo.gs):
 * aquí se avisa antes de ir a la hoja; allá se vuelve a revisar.
 */

export const LIMITE_NOMBRE = 80
export const LIMITE_VARIANTE = 40
export const LIMITE_VARIANTES = 30

export type TipoPrecio = Precio['tipo']

export const TIPOS_DE_PRECIO: { tipo: TipoPrecio; texto: string }[] = [
  { tipo: 'fijo', texto: 'Fijo' },
  { tipo: 'tarifas', texto: 'General y Alumno' },
  { tipo: 'variable', texto: 'Variable' },
]

/** Lo que se escribe en la pantalla (pesos como texto, tal cual lo teclea la persona). */
export interface FormularioProducto {
  nombre: string
  categoriaId: string
  tipoPrecio: TipoPrecio
  fijo: string
  general: string
  alumno: string
  minimo: string
  maximo: string
  variantes: string[]
  activo: boolean
}

export const FORMULARIO_VACIO: FormularioProducto = {
  nombre: '',
  categoriaId: '',
  tipoPrecio: 'fijo',
  fijo: '',
  general: '',
  alumno: '',
  minimo: '',
  maximo: '',
  variantes: [],
  activo: true,
}

const aPesos = (centavos: number) => (centavos % 100 === 0 ? String(centavos / 100) : (centavos / 100).toFixed(2))

export function formularioDe(p: ProductoDeHoja): FormularioProducto {
  const f: FormularioProducto = { ...FORMULARIO_VACIO, nombre: p.nombre, categoriaId: p.categoriaId, variantes: [...p.variantes], activo: p.activo }
  if (p.precio?.tipo === 'fijo') return { ...f, tipoPrecio: 'fijo', fijo: aPesos(p.precio.centavos) }
  if (p.precio?.tipo === 'tarifas') {
    return { ...f, tipoPrecio: 'tarifas', general: aPesos(p.precio.general), alumno: aPesos(p.precio.alumno) }
  }
  if (p.precio?.tipo === 'variable') {
    return { ...f, tipoPrecio: 'variable', minimo: aPesos(p.precio.minimo), maximo: aPesos(p.precio.maximo) }
  }
  return f
}

export type CampoProducto = 'nombre' | 'categoriaId' | 'fijo' | 'general' | 'alumno' | 'minimo' | 'maximo' | 'variantes'
export type ErroresProducto = Partial<Record<CampoProducto, string>>

/** Centavos de lo que escribió la persona, o null si no es un monto válido (> 0, máximo 2 decimales). */
export function centavosDeTexto(texto: string): number | null {
  const t = texto.trim().replace(',', '.').replace(/^\$/, '')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  const c = aCentavos(t)
  return c > 0 ? c : null
}

const mismaClave = (a: string, b: string) => normalizarBusqueda(a) === normalizarBusqueda(b)

/** Separa lo que se pegó o tecleó («Rojo, Azul») en variantes sueltas, sin vacíos. */
export function separarVariantes(texto: string): string[] {
  return texto
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
}

export function revisarFormulario(
  f: FormularioProducto,
  contexto: { categoriasIds: string[]; otros: Pick<ProductoDeHoja, 'nombre' | 'categoriaId'>[] },
): { errores: ErroresProducto; precio?: Precio } {
  const errores: ErroresProducto = {}
  const nombre = f.nombre.trim()
  if (!nombre) errores.nombre = 'Escribe el nombre'
  else if (nombre.length > LIMITE_NOMBRE) errores.nombre = `Máximo ${LIMITE_NOMBRE} letras`
  if (!f.categoriaId || !contexto.categoriasIds.includes(f.categoriaId)) errores.categoriaId = 'Elige la categoría'
  if (
    !errores.nombre &&
    !errores.categoriaId &&
    contexto.otros.some((o) => o.categoriaId === f.categoriaId && mismaClave(o.nombre, nombre))
  ) {
    errores.nombre = 'Ya hay un producto con ese nombre en esa categoría'
  }

  let precio: Precio | undefined
  if (f.tipoPrecio === 'fijo') {
    const c = centavosDeTexto(f.fijo)
    if (c === null) errores.fijo = 'Escribe el precio (mayor a $0)'
    else precio = { tipo: 'fijo', centavos: c }
  } else if (f.tipoPrecio === 'tarifas') {
    const general = centavosDeTexto(f.general)
    const alumno = centavosDeTexto(f.alumno)
    if (general === null) errores.general = 'Escribe el precio general'
    if (alumno === null) errores.alumno = 'Escribe el precio alumno'
    if (general !== null && alumno !== null) {
      if (general === alumno) errores.alumno = 'Es igual al general: usa precio fijo'
      else precio = { tipo: 'tarifas', general, alumno }
    }
  } else {
    const minimo = centavosDeTexto(f.minimo)
    const maximo = centavosDeTexto(f.maximo)
    if (minimo === null) errores.minimo = 'Escribe el precio mínimo'
    if (maximo === null) errores.maximo = 'Escribe el precio máximo'
    if (minimo !== null && maximo !== null) {
      if (maximo <= minimo) errores.maximo = `Debe ser mayor que el mínimo (${formatear(minimo)})`
      else precio = { tipo: 'variable', minimo, maximo }
    }
  }

  if (f.variantes.length > LIMITE_VARIANTES) errores.variantes = `Máximo ${LIMITE_VARIANTES} variantes`
  else if (f.variantes.some((v) => v.length > LIMITE_VARIANTE)) errores.variantes = `Cada variante, máximo ${LIMITE_VARIANTE} letras`

  return { errores, precio: Object.keys(errores).length ? undefined : precio }
}

/** ¿Cambió algo contra el producto que se abrió? (para no guardar en balde) */
export function huboCambios(f: FormularioProducto, original: ProductoDeHoja | null): boolean {
  if (!original) return true
  const o = formularioDe(original)
  return (
    f.nombre.trim() !== o.nombre ||
    f.categoriaId !== o.categoriaId ||
    f.tipoPrecio !== o.tipoPrecio ||
    f.fijo.trim() !== o.fijo ||
    f.general.trim() !== o.general ||
    f.alumno.trim() !== o.alumno ||
    f.minimo.trim() !== o.minimo ||
    f.maximo.trim() !== o.maximo ||
    f.activo !== o.activo ||
    f.variantes.join('\n') !== o.variantes.join('\n')
  )
}

export function datosParaGuardar(
  f: FormularioProducto,
  precio: Precio,
  original: ProductoDeHoja | null,
  forzar = false,
): ProductoAGuardar {
  return {
    ...(original ? { id: original.id, esperado: original.actualizado, ...(forzar ? { forzar: true } : {}) } : {}),
    nombre: f.nombre.trim(),
    categoriaId: f.categoriaId,
    precio,
    variantes: f.variantes,
    activo: f.activo,
  }
}

/** «$180» · «$200 / $150 alumno» · «$100 a $300». */
export function textoDePrecio(p: ProductoDeHoja): string {
  const x = p.precio
  if (!x) return 'Falta el precio'
  if (x.tipo === 'fijo') return formatear(x.centavos)
  if (x.tipo === 'tarifas') return `${formatear(x.general)} / ${formatear(x.alumno)} alumno`
  return `${formatear(x.minimo)} a ${formatear(x.maximo)}`
}

export const ETIQUETA_TIPO: Record<TipoPrecio, string> = { fijo: 'Fijo', tarifas: 'Tarifas', variable: 'Variable' }
