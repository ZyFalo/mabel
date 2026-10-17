import type { ToastType } from '../../stores/toastStore'

/**
 * Fondo y texto de cada aviso, con contraste AA para texto normal (4,5:1).
 *
 * Hasta el 2026-10-17 eran clases de Tailwind con texto blanco en los cuatro,
 * y dos no llegaban: blanco sobre el ámbar de aviso daba 2,2:1, y sobre el
 * verde de éxito, 3,3:1. Lo vio axe al medir abierto el aviso del alta de
 * revisión clínica (cambio `alcances-del-admin`), el primer aviso de ese tipo
 * que una prueba miraba en pantalla. El ámbar se queda y lleva tinta oscura; el
 * verde pasa al `--success-700` del propio sistema.
 *
 * Van como tokens, y aparte del componente, para que
 * `src/test/tokens-de-color.test.ts` los mida.
 */
export const ESTILOS_DE_AVISO: Record<ToastType, { fondo: string; texto: string }> = {
  success: { fondo: 'var(--success-700)', texto: 'var(--white)' },
  error: { fondo: 'var(--danger-600)', texto: 'var(--white)' },
  info: { fondo: 'var(--info-600)', texto: 'var(--white)' },
  warning: { fondo: 'var(--color-warning)', texto: 'var(--ink-900)' },
}
