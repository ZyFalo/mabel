/**
 * El aviso de que algo no se pudo cargar, una sola vez en todo el panel.
 *
 * Estaba copiado en seis sitios. Los cuatro listados lo adoptaron el
 * 2026-09-21; el Resumen, Configuración, las pestañas de Métricas y las dos
 * fichas laterales, el 2026-10-17 (⑬, cambio `repaso-del-panel`). Con eso la
 * adopción está completa: `capa-compartida-del-panel.test.ts` falla si vuelve
 * una copia.
 *
 * El aviso de «Detección de riesgo apagada» de Configuración NO es esto: no
 * es un error de carga sino un estado que dura y que lleva su propia acción.
 *
 * Tres cosas que este componente hace y las copias no hacían:
 *
 * 1. **El botón dice QUÉ reintenta.** Con un lector de pantalla, seis
 *    pantallas anunciaban el mismo «Reintentar» sin contexto. El nombre
 *    accesible lo dice, sin alargar lo que se ve.
 * 2. **Es opcional reintentar.** Hay errores que no se arreglan repitiendo
 *    —un 403— y una ficha que no abre se cierra y se vuelve a abrir.
 * 3. **Admite un título** para cuando el mensaje del servidor no basta para
 *    entender qué falló: «No se pudo abrir la ficha».
 *
 * `role="alert"`: el aviso aparece tras una acción y hay que interrumpir.
 */
interface BannerDeErrorProps {
  /** Ya formateado con `formatApiError`, nunca el `detail` en crudo. */
  mensaje: string
  /** Qué falló, en una frase corta. Va en negrita, encima del mensaje. */
  titulo?: string
  /** Si se omite, no se ofrece reintentar. */
  onReintentar?: () => void
  /**
   * Qué se vuelve a pedir, en minúscula y sin artículo: «la lista de
   * usuarios», «el resumen». Solo lo oye quien usa un lector de pantalla; en
   * la pantalla se sigue leyendo «Reintentar».
   */
  queSeReintenta?: string
}

export default function BannerDeError({
  mensaje,
  titulo,
  onReintentar,
  queSeReintenta,
}: BannerDeErrorProps) {
  return (
    <div
      role="alert"
      style={{
        marginBottom: 16,
        border: '1px solid var(--danger-200)',
        background: 'var(--danger-50)',
        borderRadius: 'var(--r-lg)',
        padding: '12px 16px',
        fontSize: 13,
        color: 'var(--danger-700)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 8,
      }}
    >
      <div style={{ minWidth: 0, flex: '1 1 220px' }}>
        {titulo && <p style={{ margin: '0 0 2px', fontWeight: 700 }}>{titulo}</p>}
        <span>{mensaje}</span>
      </div>
      {onReintentar && (
        <button
          type="button"
          onClick={onReintentar}
          aria-label={queSeReintenta ? `Reintentar cargar ${queSeReintenta}` : undefined}
          style={{
            minHeight: 28,
            padding: '2px 4px',
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--danger-700)',
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            textDecoration: 'underline',
            flexShrink: 0,
          }}
        >
          Reintentar
        </button>
      )}
    </div>
  )
}
