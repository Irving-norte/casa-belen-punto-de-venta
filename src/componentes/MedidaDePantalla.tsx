import { useEffect, useState } from 'react'
import { tarjeta } from './estilos'

interface Medida {
  ancho: number
  alto: number
  pantallaAncho: number
  pantallaAlto: number
  densidad: number
  instalada: boolean
}

function leerMedida(): Medida {
  return {
    ancho: window.innerWidth,
    alto: window.innerHeight,
    pantallaAncho: window.screen.width,
    pantallaAlto: window.screen.height,
    densidad: window.devicePixelRatio,
    instalada: window.matchMedia('(display-mode: standalone)').matches,
  }
}

/**
 * Cuánto mide de verdad el espacio de la app en esta tablet (en píxeles CSS,
 * que es lo que cuenta para el diseño). Sirve para diseñar y probar al tamaño
 * real, y cambia al girar la tablet. Solo lectura.
 */
export function MedidaDePantalla() {
  const [m, setM] = useState<Medida>(leerMedida)

  useEffect(() => {
    const actualizar = () => setM(leerMedida())
    window.addEventListener('resize', actualizar)
    window.addEventListener('orientationchange', actualizar)
    return () => {
      window.removeEventListener('resize', actualizar)
      window.removeEventListener('orientationchange', actualizar)
    }
  }, [])

  const horizontal = m.ancho >= m.alto
  const fisicos = `${Math.round(m.pantallaAncho * m.densidad)}×${Math.round(m.pantallaAlto * m.densidad)}`

  return (
    <section className={`${tarjeta} space-y-2`} data-testid="medida-pantalla">
      <h2 className="text-lg font-semibold">Esta pantalla</h2>
      <p className="text-sm text-barro">Lo que mide el espacio de la app. Sirve para ajustar el diseño a esta tablet.</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-barro">Espacio de la app</dt>
        <dd className="tabular-nums" data-testid="medida-espacio">
          {m.ancho} × {m.alto} px
        </dd>
        <dt className="text-barro">Orientación</dt>
        <dd>{horizontal ? 'Horizontal' : 'Vertical'}</dd>
        <dt className="text-barro">Densidad</dt>
        <dd className="tabular-nums">{Number(m.densidad.toFixed(2))}</dd>
        <dt className="text-barro">Pantalla completa</dt>
        <dd className="tabular-nums">
          {m.pantallaAncho} × {m.pantallaAlto} px ({fisicos} físicos)
        </dd>
        <dt className="text-barro">Abierta como</dt>
        <dd>{m.instalada ? 'App instalada' : 'Navegador'}</dd>
      </dl>
    </section>
  )
}
