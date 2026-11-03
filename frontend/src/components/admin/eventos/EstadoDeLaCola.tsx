import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { EstadoDeLosContadores } from '../../../stores/adminStore'

/**
 * Cuántos eventos quedan sin revisar, arriba de la cola (P09).
 *
 * Es el número del menú lateral (`useAdminStore`): al administrador le llega
 * en el Resumen (`safety_events_active`) y a revisión clínica de
 * `/admin/safety-events/pending-count`. No se pide nada nuevo. Mientras no ha
 * llegado no se dice un cero: «Nada sin revisar» con un número que nadie ha
 * medido sería la frase más peligrosa del panel.
 */
export default function EstadoDeLaCola({
  pendientes,
  estado,
}: {
  pendientes: number
  estado: EstadoDeLosContadores
}) {
  return (
    <div className="cola-estado">
      {/* «Nada sin revisar» solo con una medida que llegó: con la última
          fallida se dice que no se pudo comprobar (hallazgo 3 de la revisión). */}
      {estado === 'fallo' && (
        <p
          className="cola-estado__cifra inline-flex items-center"
          style={{ margin: 0, gap: 8, color: 'var(--warn-700)' }}
        >
          <AlertTriangle size={22} aria-hidden="true" />
          <span className="cola-estado__unidad">
            No se pudo comprobar cuántos quedan sin revisar
          </span>
        </p>
      )}
      {estado === 'medidos' &&
        (pendientes > 0 ? (
          <p className="cola-estado__cifra" style={{ margin: 0, color: 'var(--danger-700)' }}>
            {pendientes.toLocaleString('es-CO')}{' '}
            <span className="cola-estado__unidad">sin revisar</span>
          </p>
        ) : (
          <p
            className="cola-estado__cifra inline-flex items-center"
            style={{ margin: 0, gap: 8, color: 'var(--success-700)' }}
          >
            <CheckCircle2 size={22} aria-hidden="true" />
            <span className="cola-estado__unidad">Nada sin revisar</span>
          </p>
        ))}
      {/* El orden de verdad: el servidor manda la cola por triaje, y la vista
          por conversaciones lo conserva. P09 decía «más recientes primero»,
          que no es el orden de la cola. */}
      <p className="cola-estado__orden" style={{ margin: 0 }}>
        Lo pendiente y lo más grave, primero.
      </p>
    </div>
  )
}
