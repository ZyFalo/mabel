/**
 * «Hay más columnas a la derecha».
 *
 * A 768 px la tabla de Usuarios esconde 349 px y la de Bitácora 113. Se
 * pueden alcanzar —el contenedor desplaza con rueda, dedo y teclado, y eso
 * está comprobado— pero NADA lo dice. Quien mira ve una tabla que parece
 * completa y se pierde las columnas de la derecha: en Usuarios, «Sesiones»
 * y «Estado»; en Bitácora, la IP.
 *
 * Por qué no se reutiliza `ui/Scrollable`: su hook mide `scrollTop`,
 * `scrollHeight` y dibuja con `translateY`. Es una barra VERTICAL, y aquí el
 * desborde es horizontal. Adaptarlo significaría duplicar toda su lógica con
 * el eje cambiado para un caso que se resuelve con una línea de texto.
 *
 * Y una línea de texto es mejor que una barra dibujada: la barra dice «esto
 * se mueve», el texto dice QUÉ te estás perdiendo y cuánto. Desaparece en
 * cuanto se llega al final, porque a partir de ahí ya no hay nada que
 * anunciar.
 *
 * No lleva `aria-live`: quien usa un lector de pantalla no navega la tabla
 * por desplazamiento sino por celdas, y el `<caption>` y los `scope` ya le
 * dicen qué columnas hay. Anunciarle esto sería ruido sobre algo que a él no
 * le pasa.
 */
interface AvisoDeDesplazamientoProps {
  /** Píxeles que quedan fuera a la derecha. Con 0 o menos no se pinta nada. */
  ocultos: number
  /** Si ya se desplazó hasta el final, el aviso sobra. */
  alFinal: boolean
}

export default function AvisoDeDesplazamiento({ ocultos, alFinal }: AvisoDeDesplazamientoProps) {
  if (ocultos <= 0 || alFinal) return null

  return (
    <p
      className="admin-aviso-desplazamiento"
      style={{
        margin: 0,
        padding: '6px 16px',
        fontSize: 'var(--text-xs)',
        color: 'var(--ink-500)',
        background: 'var(--ink-50)',
        borderTop: '1px solid var(--ink-100)',
        display: 'flex',
        alignItems: 'center',
        gap: 6,
      }}
    >
      <span aria-hidden>→</span>
      Hay más columnas a la derecha. Desliza la tabla para verlas.
    </p>
  )
}
