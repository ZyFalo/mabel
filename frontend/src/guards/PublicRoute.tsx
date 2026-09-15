import { Navigate, Outlet } from 'react-router-dom'
import { useAuthStore } from '../stores/authStore'
import { homeForRole } from '../constants/roles'

export default function PublicRoute() {
  const { isAuthenticated, user } = useAuthStore()

  if (isAuthenticated && user) {
    // `homeForRole` y no un ternario propio: con el rol clínico (mig 014)
    // el ternario `role === 'admin' ? '/admin' : '/home'` mandaba al
    // revisor a la home del estudiante, donde `RoleGuard` lo rebotaba —
    // un rebote entre guardias que el usuario ve como un parpadeo. El
    // mapa de casas vive en un solo sitio justamente para esto.
    return <Navigate to={homeForRole(user.role)} replace />
  }

  return <Outlet />
}
