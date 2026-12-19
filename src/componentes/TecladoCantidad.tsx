/**
 * Teclado numérico en pantalla para capturar cantidades (piezas, kilos,
 * metros). Como el de montos, evita que el teclado del sistema tape media
 * pantalla de la tablet. `valor` es el texto tal como se teclea ("12", "0.5").
 */
export function TecladoCantidad({
  valor,
  onChange,
  decimales = 3,
}: {
  valor: string
  onChange: (valor: string) => void
  /** Cuántos decimales se permiten (0 = solo enteros, para piezas). */
  decimales?: number
}) {
  function teclear(tecla: string) {
    if (tecla === 'borrar') return onChange(valor.slice(0, -1))
    if (tecla === '.') {
      if (decimales === 0 || valor.includes('.')) return
      return onChange((valor || '0') + '.')
    }
    const [, dec] = valor.split('.')
    if (dec != null && dec.length >= decimales) return
    if (valor === '0') return onChange(tecla)
    if (valor.replace('.', '').length >= 8) return
    onChange(valor + tecla)
  }

  return (
    <div className="grid grid-cols-3 gap-2">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', decimales === 0 ? '' : '.', '0', 'borrar'].map((t, i) =>
        t === '' ? (
          <span key={i} />
        ) : (
          <button
            key={t}
            type="button"
            onClick={() => teclear(t)}
            aria-label={t === 'borrar' ? 'Borrar' : t}
            className="h-14 rounded-xl bg-manteca text-2xl font-medium text-espresso hover:bg-linea active:bg-linea-fuerte corto:h-11"
          >
            {t === 'borrar' ? '⌫' : t}
          </button>
        ),
      )}
    </div>
  )
}

/** "12" → 12 · "0.5" → 0.5 · vacío o inválido → null. */
export function textoACantidad(texto: string): number | null {
  const t = texto.trim()
  if (t === '' || t === '.' || !/^\d+(\.\d+)?$/.test(t)) return null
  return Number(t)
}
