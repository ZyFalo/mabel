/**
 * El turno anterior, atenuado. En móvil se ven los dos últimos turnos y el
 * anterior pasa a segundo plano, pero se tiene que seguir leyendo (Q-5,
 * decisión del PO del 2026-09-26: ningún texto del estudiante bajo 4,5:1).
 * Hasta esa fecha se atenuaba con `opacity: 0.55` sobre la burbuja entera: el
 * blanco sobre el rojo quedaba en 3:1 y la tinta de Mabel en 4,2:1. Con
 * colores en vez de opacidad, el contraste no depende del fondo de la página
 * y axe lo mide igual que lo pinta el navegador (con `opacity` no: mezcla el
 * texto dos veces y da de menos). Blanco sobre `--mabel-500`, 4,8:1;
 * `--ink-500` sobre blanco, 5,6:1, el mismo gris de las palabras ya leídas.
 * Lo vigilan `tokens-de-color.test.ts` y `e2e/contraste-del-estudiante.spec.ts`.
 */
const ATENUADO = {
  fondoDelEstudiante: 'var(--mabel-500)',
  tintaDeMabel: 'var(--ink-500)',
} as const

interface VoiceBubbleProps {
  role: string
  text: string
  fading?: boolean
  /** Palabra que Mabel pronuncia ahora mismo; -1 = sin resaltado. */
  highlightIndex?: number
}

export default function VoiceBubble({ role, text, fading, highlightIndex = -1 }: VoiceBubbleProps) {
  const isUser = role === 'user'
  // Resaltado palabra a palabra: solo se parte el texto cuando de verdad
  // hay una palabra activa, para no llenar el DOM de spans en cada burbuja.
  const words = highlightIndex >= 0 ? text.split(/(\s+)/) : null
  return (
    // La raíz es un `<li>` porque esta burbuja SIEMPRE es un turno dentro
    // del `<ol>` de la transcripción; si algún día se usara fuera de una
    // lista, habría que devolverle el `<div>`. Sin estilos nuevos: el
    // `list-style: none` del `<ol>` quita la viñeta y un elemento de lista
    // sin marcador se maqueta exactamente como el bloque que era.
    <li
      style={{
        width: '100%',
        textAlign: isUser ? 'right' : 'left',
      }}
    >
      <div
        // Mismo lenguaje que las burbujas del chat (D-25): radios de los
        // tokens, `--text-md`, y la de Mabel con hairline y sin sombra —
        // papel, no tarjeta flotante.
        style={{
          display: 'inline-block',
          maxWidth: '82%',
          padding: '11px 15px',
          background: isUser
            ? fading
              ? ATENUADO.fondoDelEstudiante
              : 'var(--mabel-600)'
            : 'var(--white)',
          color: isUser ? 'var(--white)' : fading ? ATENUADO.tintaDeMabel : 'var(--ink-900)',
          transition:
            'background-color var(--dur-slow) var(--ease-out), color var(--dur-slow) var(--ease-out)',
          borderRadius: isUser
            ? 'var(--r-xl) var(--r-xl) var(--r-xs) var(--r-xl)'
            : 'var(--r-xs) var(--r-xl) var(--r-xl) var(--r-xl)',
          fontSize: 'var(--text-md)',
          lineHeight: 1.55,
          border: isUser ? 'none' : '1px solid var(--ink-200)',
          // En el modo voz la respuesta es la protagonista y compite con un
          // fondo con gradiente, así que aquí sí lleva sombra —a diferencia
          // del chat, donde el hilo es papel liso y basta el hairline.
          boxShadow: isUser ? 'var(--shadow-sm)' : 'var(--shadow-md)',
          textAlign: 'left',
          whiteSpace: 'pre-wrap',
        }}
      >
        {words
          ? words.map((chunk, i) =>
              /^\s+$/.test(chunk)
                ? chunk
                : (() => {
                    // `words` conserva los separadores para no perder los
                    // espacios, así que el índice de palabra va de dos en dos.
                    const posicion = i / 2
                    const esActual = posicion === highlightIndex
                    const yaLeida = posicion < highlightIndex
                    return (
                      <span
                        key={i}
                        data-word-active={esActual ? '' : undefined}
                        style={{
                          // Jerarquía de lectura: lo ya dicho se apaga, lo que
                          // viene espera en segundo plano y la palabra que
                          // suena va en tinta plena. Los tres tonos se
                          // mantienen por encima del umbral de contraste: aquí
                          // se marca el foco, no se esconde el texto.
                          color: esActual
                            ? 'var(--ink-900)'
                            : yaLeida
                              ? 'var(--ink-500)'
                              : 'var(--ink-700)',
                          background: esActual ? 'var(--mabel-100)' : 'transparent',
                          borderRadius: 4,
                          transition: 'background-color 120ms ease, color 200ms ease',
                        }}
                      >
                        {chunk}
                      </span>
                    )
                  })(),
            )
          : text}
      </div>
    </li>
  )
}
