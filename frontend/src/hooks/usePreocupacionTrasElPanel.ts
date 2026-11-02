import { useEffect, useState } from 'react'

/** Lo que Mabel sigue preocupada después de que se cierra el panel SOS. */
export const PREOCUPADA_TRAS_EL_PANEL_MS = 12000

/**
 * La cara de preocupación de Mabel en el chat: puesta mientras el panel SOS
 * está abierto (`riesgo`, el `riskDetected` del almacén) y un rato después de
 * cerrarse, porque la crisis no se despacha en el instante en que se cierra el
 * panel y volver de golpe a la cara de siempre suena a que no pasó nada.
 *
 * El rato se cuenta desde que se cierra. Hasta el 2026-10-18 se contaba desde
 * que se detectaba el riesgo, y cerrar el panel cancelaba el temporizador:
 * cerrado antes de 12 s, la preocupación se quedaba para el resto de la
 * conversación (lo encontró el agente de la tesis al cotejarla con el código).
 *
 * El cierre se nota al pintar, comparando con el valor anterior (el patrón de
 * React para «ajustar el estado cuando cambia una prop»), y no en un efecto:
 * así el rato empieza en el mismo render en que se cierra el panel. Un riesgo
 * nuevo durante el rato lo corta, y al cerrarse otra vez empieza uno entero.
 */
export default function usePreocupacionTrasElPanel(riesgo: boolean): boolean {
  const [anterior, setAnterior] = useState(riesgo)
  const [sostenida, setSostenida] = useState(false)
  if (riesgo !== anterior) {
    setAnterior(riesgo)
    // Se cerró el panel: empieza el rato. Se abrió: lo pone `riesgo`.
    setSostenida(!riesgo)
  }
  useEffect(() => {
    if (!sostenida) return
    const temporizador = window.setTimeout(() => setSostenida(false), PREOCUPADA_TRAS_EL_PANEL_MS)
    return () => window.clearTimeout(temporizador)
  }, [sostenida])
  return riesgo || sostenida
}
