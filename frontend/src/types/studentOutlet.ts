/**
 * Las pestañas del diálogo de Ajustes (`components/settings/Settings.tsx`).
 * Vive aquí, y no en el diálogo, porque la barra lateral, el menú de la cuenta
 * y el contexto del `Outlet` la necesitan sin importar el diálogo entero.
 */
export type TabId = 'privacy' | 'voice' | 'account' | 'arco'

/**
 * Shape of the Outlet context exposed by `StudentLayout` to its children.
 * Use with `useOutletContext<StudentOutletContext>()` in any page rendered
 * under `<Route element={<StudentLayout />}>` (also forwarded through the
 * ConsentGuard + OnboardingGuard intermediates).
 */
export interface StudentOutletContext {
  /** Opens the global SOS crisis panel. */
  /** Abre el panel SOS por acción del estudiante (trigger 'manual'). */
  openCrisis: () => void
  /** Abre el panel SOS por detección automática de riesgo en el chat (trigger 'auto'). */
  openCrisisAuto: () => void
  /**
   * Opens the global Settings modal. Optional `tab` argument deep-links to
   * a specific section ('privacy' | 'voice' | 'account' | 'arco'). Replaces the legacy `navigate('/settings?tab=...')` flow.
   */
  openSettings: (tab?: TabId) => void
}
