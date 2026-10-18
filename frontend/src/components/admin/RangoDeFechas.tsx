/**
 * El par «desde / hasta» de los filtros, una sola vez.
 *
 * Estaba escrito cinco veces —Users, Reports, SafetyEvents, AuditLogs y
 * Metrics—, diez `<input type="date">` con exactamente las mismas clases.
 * Solo cambiaban los `id`, las etiquetas y el ancho.
 *
 * ADOPTADO HOY en los cuatro listados. `Metrics.tsx` SIGUE con el suyo, con
 * los `id` fijos `metrics-from`/`metrics-to` que esta cabecera cita justo
 * debajo como el defecto a corregir: su rango no es un filtro de listado sino
 * un borrador que se aplica con un botón, así que la migración no era
 * mecánica y quedó fuera.
 *
 * Tres cosas que este componente arregla y las cinco copias tenían mal:
 *
 * 1. **Los `id` eran fijos.** Cuatro páginas usan `filter-from`/`filter-to`
 *    y Métricas `metrics-from`/`metrics-to`. Hoy no se pisan porque nunca
 *    conviven dos rangos en una pantalla, pero el día que convivan las
 *    etiquetas apuntarán al campo equivocado y nadie lo notará mirando:
 *    solo se rompe para quien usa un lector de pantalla o pulsa la etiqueta.
 *    Aquí los genera `useId`.
 *
 * 2. **Un rango invertido no decía nada.** Poner «desde» después de «hasta»
 *    devuelve cero resultados, y la pantalla lo cuenta como «no hay datos».
 *    Ahora el navegador lo impide con `min`/`max` —gratis y sin texto— y si
 *    aun así llega invertido (desde la URL, por ejemplo) se explica.
 *
 * Sobre el formato que muestra el campo (`dd/mm/aaaa`), que NO es cosa
 * nuestra y conviene dejarlo escrito para no volver a «arreglarlo»: lo dibuja
 * el navegador según SU idioma, no según el `lang` del documento —que aquí ya
 * es `es`— ni según nada que se pueda poner en este componente. Comprobado el
 * 2026-09-21 lanzando Chromium con `--lang=es-CO`: el campo pasa de
 * `mm/dd/yyyy` a `dd/mm/yyyy` sin tocar una línea de código. Si alguna vez se
 * ve en formato estadounidense, es el navegador de quien mira, no el panel.
 */
import { useId } from 'react'

interface RangoDeFechasProps {
  desde: string
  hasta: string
  /** Recibe qué extremo cambió y su valor nuevo, en ISO corto (`2026-09-21`). */
  onCambiar: (extremo: 'desde' | 'hasta', valor: string) => void
  /** «Desde» por defecto. Users dice «Registro desde», que es más claro. */
  etiquetaDesde?: string
  etiquetaHasta?: string
  /** Ancho mínimo de cada campo. 150 es el de las cuatro páginas de filtros. */
  anchoMinimo?: number
}

const CLASES_CAMPO =
  'border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary'

const CLASES_ETIQUETA = 'text-[10px] font-semibold uppercase tracking-wider text-text-primary/60'

export default function RangoDeFechas({
  desde,
  hasta,
  onCambiar,
  etiquetaDesde = 'Desde',
  etiquetaHasta = 'Hasta',
  anchoMinimo = 150,
}: RangoDeFechasProps) {
  const idDesde = useId()
  const idHasta = useId()
  const idAviso = useId()

  // Comparación de cadenas y no de fechas: el formato del `<input type="date">`
  // es siempre `AAAA-MM-DD`, donde el orden alfabético y el cronológico son
  // el mismo. Construir dos `Date` aquí solo añadiría husos horarios a un
  // problema que no los tiene.
  const invertido = desde !== '' && hasta !== '' && desde > hasta

  return (
    <>
      <div className="flex flex-col gap-1" style={{ minWidth: anchoMinimo }}>
        <label htmlFor={idDesde} className={CLASES_ETIQUETA}>
          {etiquetaDesde}
        </label>
        <input
          id={idDesde}
          type="date"
          value={desde}
          // El navegador impide elegir un inicio posterior al fin. Es la
          // versión que no hace falta leer.
          max={hasta || undefined}
          aria-describedby={invertido ? idAviso : undefined}
          aria-invalid={invertido || undefined}
          onChange={(e) => onCambiar('desde', e.target.value)}
          className={CLASES_CAMPO}
        />
      </div>

      <div className="flex flex-col gap-1" style={{ minWidth: anchoMinimo }}>
        <label htmlFor={idHasta} className={CLASES_ETIQUETA}>
          {etiquetaHasta}
        </label>
        <input
          id={idHasta}
          type="date"
          value={hasta}
          min={desde || undefined}
          aria-describedby={invertido ? idAviso : undefined}
          aria-invalid={invertido || undefined}
          onChange={(e) => onCambiar('hasta', e.target.value)}
          className={CLASES_CAMPO}
        />
      </div>

      {invertido && (
        <p
          id={idAviso}
          role="alert"
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--danger-700)',
            margin: 0,
            alignSelf: 'flex-end',
            paddingBottom: 6,
          }}
        >
          La fecha inicial es posterior a la final, así que no habrá resultados.
        </p>
      )}
    </>
  )
}
