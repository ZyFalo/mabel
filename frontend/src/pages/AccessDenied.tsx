import { Link } from 'react-router-dom'
import { ShieldOff } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { homeForRole } from '../constants/roles'

export default function AccessDenied() {
  const user = useAuthStore((s) => s.user)
  // La salida sale del MISMO mapa que usa RoleGuard para rebotar
  // (`homeForRole`). Estaba fija en `/home`, que es la zona de
  // estudiante: al revisor clínico el botón «Volver al inicio» lo
  // devolvía justo a otra pantalla prohibida, y el guardia lo mandaba
  // de vuelta aquí. Un callejón sin salida en la única página cuyo
  // trabajo es ofrecer una.
  const home = homeForRole(user?.role)

  return (
    // `<main>`: esta pantalla vive fuera de `StudentLayout` y de
    // `AuthShell`, los dos sitios que aportan el landmark, así que sin
    // esto su contenido queda entero fuera de región (`axe-core`:
    // landmark-one-main + region ×3, medido el 2026-09-15).
    <main className="min-h-screen bg-bg-main flex items-center justify-center px-4">
      <div className="text-center max-w-md">
        <div className="flex justify-center mb-6">
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: 'var(--warn-50)',
              color: 'var(--warn-600)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ShieldOff size={26} />
          </div>
        </div>
        <h1 className="text-2xl font-bold text-text-primary mb-3">Acceso denegado</h1>
        {/* «No hiciste nada mal» es deliberado: quien llega aquí suele
            creer que rompió algo. Esta pantalla la ve un estudiante que
            pinchó un enlace que no le tocaba, no un atacante. */}
        <p className="text-text-primary/60 mb-8">
          Tu cuenta no tiene permisos para ver esta página. No hiciste nada mal: es una zona
          reservada al equipo de investigación.
        </p>
        <Link
          to={home}
          className="px-6 py-3 bg-primary text-white rounded-lg font-medium hover:bg-primary/90 transition-colors"
        >
          Volver a mi inicio
        </Link>
      </div>
    </main>
  )
}
