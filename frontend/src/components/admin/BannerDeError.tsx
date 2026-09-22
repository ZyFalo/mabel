/**
 * El aviso de que algo no se pudo cargar, una sola vez.
 *
 * Estaba copiado, byte a byte, en seis sitios: Dashboard, Reportes, Usuarios,
 * Eventos de seguridad, Bitácora y Configuración. Lo único que cambiaba entre
 * ellos era a qué función llamaba «Reintentar». Treinta líneas de estilos en
 * línea, idénticas, repetidas media docena de veces.
 *
 * ADOPTADO HOY en los cuatro listados —Usuarios, Reportes, Eventos de
 * seguridad y Bitácora—. SIGUEN con su copia en línea: `Dashboard.tsx:611`,
 * `Config.tsx:1173` y `:2492`, y `Metrics.tsx:149`. No son un descuido de
 * esta migración: esas tres páginas no pasaron por ella porque no son
 * listados, y migrarlas es trabajo pendiente. Se dice aquí para que nadie
 * lea esta cabecera, dé la duplicación por resuelta y deje de mirar.
 *
 * Dos cosas que este componente hace y las seis copias no hacían:
 *
 * 1. **El botón dice QUÉ reintenta.** Las seis ponían `Reintentar` a secas.
 *    Con un lector de pantalla, seis pantallas distintas anunciaban el mismo
 *    botón sin contexto; y en la Bitácora, donde el aviso convive con los
 *    filtros, no quedaba claro si reintentaba la consulta o la reiniciaba.
 *    Ahora el nombre accesible lo dice, sin alargar lo que se ve.
 *
 * 2. **Es opcional reintentar.** Hay errores que no se arreglan repitiendo
 *    —un 403, por ejemplo— y ofrecer el botón invita a insistir en balde.
 *
 * Sobre `role="alert"`: se conserva de las seis copias y es correcto. El
 * aviso aparece después de una acción del usuario y hay que interrumpirle;
 * no es contenido que ya estuviera ahí.
 */
interface BannerDeErrorProps {
  /** Ya formateado con `formatApiError`, nunca el `detail` en crudo. */
  mensaje: string
  /** Si se omite, no se ofrece reintentar. */
  onReintentar?: () => void
  /**
   * Qué se vuelve a pedir, en minúscula y sin artículo: «la lista de
   * usuarios», «el registro de auditoría». Solo lo oye quien usa un lector
   * de pantalla; en la pantalla se sigue leyendo «Reintentar».
   */
  queSeReintenta?: string
}

export default function BannerDeError({
  mensaje,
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
        gap: 12,
      }}
    >
      <span>{mensaje}</span>
      {onReintentar && (
        <button
          type="button"
          onClick={onReintentar}
          aria-label={queSeReintenta ? `Reintentar cargar ${queSeReintenta}` : undefined}
          style={{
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
