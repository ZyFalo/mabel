/**
 * useEsperaDelModelo — la espera de una respuesta de Mabel, en un solo sitio.
 *
 * Junta lo que Chat y Voz calculaban cada uno por su lado:
 *
 *   - cuánto va de espera (`useElapsedSeconds`);
 *   - con qué perfil se cuenta —el caliente o el de arranque en frío—,
 *     según el estado vivo del modelo (`/llm/health`), reevaluado en cada
 *     sondeo;
 *   - qué etapa y qué cara se muestran, sin retroceder dentro de una espera
 *     aunque el modelo cambie de estado a mitad (`advanceWait`);
 *   - y una comprobación puntual del estado del modelo al cruzar el corte
 *     anómalo del perfil caliente sin primera palabra.
 *
 * Las cifras y los textos no viven aquí: `constants/llmWait.ts`,
 * `utils/streamingStatus.ts` y `utils/mabelStatus.ts`.
 *
 * POR QUÉ LA COMPROBACIÓN PUNTUAL. `useLlmPrewarm` sondea cada 30 s y el
 * servidor cachea el estado 15 s, así que lo que se ve puede ir hasta unos
 * 45 s por detrás. Si el estudiante escribe con el chip en «Mabel lista»
 * y el modelo ya se había apagado, el perfil caliente acabaría diciéndole
 * que algo va mal en mitad de un arranque normal. `recheck()` al cruzar
 * `WAIT_STAGE_SECONDS.unusual` lo descubre a tiempo; hasta ese corte, los
 * textos del caliente son ciertos también en frío. No cambia los
 * intervalos del sondeo, que la auditoría desaconseja tocar.
 *
 * LO QUE NO RETROCEDE se guarda como estado y se ajusta DURANTE el render,
 * con el patrón de React para recordar algo de renders anteriores, y no en
 * un efecto: con un efecto habría un render con la etapa vieja, y la región
 * viva del hilo lo anunciaría.
 */
import { useEffect, useRef, useState } from 'react'
import useElapsedSeconds from './useElapsedSeconds'
import type { LlmStatus } from './useLlmPrewarm'
import {
  WAIT_STAGE_SECONDS,
  advanceWait,
  thinkingStageFor,
  waitProfileFor,
  waitStageFor,
  type ThinkingStage,
  type WaitProfile,
  type WaitProgress,
  type WaitStage,
} from '../constants/llmWait'

interface Opciones {
  /** Hay una espera en curso: cuenta el tiempo. */
  activa: boolean
  /** El estado del modelo según `/llm/health` (`useLlmPrewarm().status`). */
  estadoDelModelo: LlmStatus
  /** Aún no llegó nada que leer. Con la respuesta ya en pantalla no se pregunta. */
  sinPrimeraPalabra: boolean
  /** Vuelve a preguntar por el estado del modelo (`useLlmPrewarm().recheck`). */
  recheck: () => void
}

export interface EsperaDelModelo {
  /** Segundos de esta espera; 0 si no hay ninguna. */
  segundos: number
  /** El perfil con el que se cuenta ahora. */
  perfil: WaitProfile
  /** La etapa que se muestra: la más tardía alcanzada en esta espera. */
  etapa: WaitStage
  /** La cara de Mabel (`thinkingStage` de `LayeredMabelAvatar`). */
  cara: ThinkingStage
}

function mismoRecorrido(a: WaitProgress | null, b: WaitProgress | null): boolean {
  if (a === null || b === null) return a === b
  return (
    a.profile === b.profile &&
    a.stage === b.stage &&
    a.face === b.face &&
    a.warmSince === b.warmSince
  )
}

export default function useEsperaDelModelo({
  activa,
  estadoDelModelo,
  sinPrimeraPalabra,
  recheck,
}: Opciones): EsperaDelModelo {
  const segundos = useElapsedSeconds(activa)
  const perfil = waitProfileFor(estadoDelModelo)

  // `advanceWait` es idempotente con los mismos datos, así que el ajuste
  // converge en un render: el segundo ya no encuentra nada que cambiar.
  const [recorrido, setRecorrido] = useState<WaitProgress | null>(null)
  const siguiente = activa ? advanceWait(recorrido, perfil, segundos) : null
  if (!mismoRecorrido(recorrido, siguiente)) setRecorrido(siguiente)

  // Una vez por tramo caliente: `warmSince` identifica el tramo, y cambia
  // si el modelo pasa por frío y vuelve a estar listo.
  const preguntadoEnTramo = useRef<number | null>(null)
  useEffect(() => {
    if (!recorrido) {
      preguntadoEnTramo.current = null
      return
    }
    if (!sinPrimeraPalabra || recorrido.profile !== 'warm') return
    if (segundos - recorrido.warmSince < WAIT_STAGE_SECONDS.unusual) return
    if (preguntadoEnTramo.current === recorrido.warmSince) return
    preguntadoEnTramo.current = recorrido.warmSince
    recheck()
  }, [recorrido, sinPrimeraPalabra, segundos, recheck])

  const etapa = siguiente?.stage ?? waitStageFor(perfil, 0)
  return { segundos, perfil, etapa, cara: siguiente?.face ?? thinkingStageFor(etapa) }
}
