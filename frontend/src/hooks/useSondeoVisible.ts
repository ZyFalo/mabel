import { useEffect, useRef } from 'react'

/**
 * Repite una consulta cada `intervaloMs` SOLO mientras la pestaña está a la
 * vista (PER2-05, cambio `rendimiento`).
 *
 * Qué resuelve. El Resumen del panel refrescaba sus cifras cada 30 s y el
 * contador del menú cada 60 s con un `setInterval` que no miraba la
 * visibilidad: con el panel abierto en una pestaña de fondo, o la ventana
 * minimizada, seguían saliendo unas 16 consultas agregadas por llamada a la
 * base de datos, para nadie. `useLlmPrewarm` ya tenía su propia guarda; esta es
 * la versión compartida para el panel.
 *
 * Qué hace:
 * - con la pestaña visible, llama a `consulta` cada `intervaloMs`;
 * - cuando se oculta, detiene el intervalo (no queda ninguno corriendo);
 * - cuando vuelve, llama a `consulta` en el acto y reanuda el intervalo desde
 *   ahí, para que quien regresa no vea cifras de hace cinco minutos hasta el
 *   siguiente tic. Si la última consulta tiene menos de medio intervalo, lo
 *   medido sigue fresco y solo reanuda: quien alterna de pestaña cada pocos
 *   segundos lanzaría más consultas que el sondeo que este gancho quería quitar;
 * - si estuvo oculta más de un intervalo, avisa antes con `alVolverTarde`: lo
 *   medido ya es viejo, y quien lo enseña puede dejar de darlo por bueno mientras
 *   llega la respuesta;
 * - una consulta que falla no detiene el sondeo;
 * - un aviso de «visible» con la pestaña ya visible no hace nada: no hay nada
 *   que reanudar, y no se duplica el intervalo.
 *
 * Qué NO hace: no consulta al montarse. La carga con la que cada pantalla se
 * abre es de la pantalla, y se hace igual aunque la pestaña se abra oculta
 * (un enlace abierto en una pestaña de fondo): este gancho solo se ocupa del
 * refresco periódico. Tampoco consulta el estado del modelo: quien lo use para
 * un refresco que toque `/llm/health` despertaría Modal (PER3-03), así que la
 * `consulta` que se le da debe ser solo la de las cifras.
 *
 * `consulta` puede cambiar de identidad en cada pintado: se lee siempre la
 * última, sin reiniciar el intervalo. Cambiar `intervaloMs` sí lo reinicia.
 */
export default function useSondeoVisible(
  consulta: () => unknown,
  intervaloMs: number,
  alVolverTarde?: () => void,
): void {
  const ultimaConsulta = useRef(consulta)
  const ultimoAviso = useRef(alVolverTarde)
  useEffect(() => {
    ultimaConsulta.current = consulta
    ultimoAviso.current = alVolverTarde
  })

  useEffect(() => {
    let intervalo: number | undefined
    // La pantalla hace su propia carga al abrirse: cuenta como la primera consulta.
    let consultadaEn = Date.now()
    let ocultaDesde = document.visibilityState === 'visible' ? null : Date.now()

    const consultar = async () => {
      consultadaEn = Date.now()
      try {
        await ultimaConsulta.current()
      } catch (error) {
        console.error('[useSondeoVisible] la consulta falló', error)
      }
    }

    const reanudar = () => {
      if (intervalo !== undefined) return
      intervalo = window.setInterval(() => void consultar(), intervaloMs)
    }

    const detener = () => {
      if (intervalo === undefined) return
      window.clearInterval(intervalo)
      intervalo = undefined
    }

    const alCambiarLaVisibilidad = () => {
      if (document.visibilityState !== 'visible') {
        detener()
        ocultaDesde ??= Date.now()
        return
      }
      // Ya corría: era un aviso repetido, no una vuelta.
      if (intervalo !== undefined) return
      const ahora = Date.now()
      if (ocultaDesde !== null && ahora - ocultaDesde > intervaloMs) ultimoAviso.current?.()
      ocultaDesde = null
      if (ahora - consultadaEn >= intervaloMs / 2) void consultar()
      reanudar()
    }

    if (document.visibilityState === 'visible') reanudar()
    document.addEventListener('visibilitychange', alCambiarLaVisibilidad)

    return () => {
      detener()
      document.removeEventListener('visibilitychange', alCambiarLaVisibilidad)
    }
  }, [intervaloMs])
}
