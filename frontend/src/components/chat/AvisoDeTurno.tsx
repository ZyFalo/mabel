import './AvisoDeTurno.css'

/**
 * El aviso de un turno que se quedó sin respuesta, dentro de la conversación
 * (P01, cambio `pulido-del-estudiante`).
 *
 * Antes era un aviso rojo que se iba solo en cuatro segundos, arriba, donde
 * está el SOS: quien acababa de escribir algo difícil se quedaba sin saber si
 * su mensaje llegó ni qué hacer. Ahora vive en el hilo, debajo de su mensaje,
 * con dos salidas: «Reintentar», que pide la respuesta de ese mismo mensaje
 * sin duplicarlo, y escribir (o decir) otra cosa.
 *
 * El texto es el del servidor, o el del cliente cuando se corta la conexión
 * (`AVISO_DE_CONEXION_CORTADA`): el común de B4, que ya termina recordando el
 * botón SOS. No se escribe aquí otro.
 *
 * El texto se anuncia (`role="alert"`); el foco se queda donde estaba, porque
 * el estudiante puede querer escribir sin más. Al pulsar «Reintentar», el botón
 * se va con el aviso: quien lo monta lleva el foco a un sitio estable antes de que
 * caiga en `body` (el final de la conversación en el chat, sus turnos en el modo
 * voz; el cuadro y «Hablar» están deshabilitados mientras se espera).
 */
interface AvisoDeTurnoProps {
  /** El aviso entero, con el recordatorio del SOS. */
  aviso: string
  onReintentar: () => void
  onOtraCosa: () => void
  /** «Escribir otra cosa» en el chat; «Decir otra cosa» en el modo voz. */
  textoOtraCosa?: string
  /** Mientras otro envío está en vuelo no se puede reintentar. */
  ocupado?: boolean
}

export default function AvisoDeTurno({
  aviso,
  onReintentar,
  onOtraCosa,
  textoOtraCosa = 'Escribir otra cosa',
  ocupado = false,
}: AvisoDeTurnoProps) {
  return (
    <div className="aviso-de-turno">
      <p role="alert" className="aviso-de-turno__texto">
        {aviso}
      </p>
      <div className="aviso-de-turno__acciones">
        <button
          type="button"
          className="aviso-de-turno__reintentar"
          onClick={onReintentar}
          disabled={ocupado}
        >
          Reintentar
        </button>
        <button type="button" className="aviso-de-turno__otra" onClick={onOtraCosa}>
          {textoOtraCosa}
        </button>
      </div>
    </div>
  )
}
