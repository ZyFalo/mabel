import { Navigate, Outlet } from 'react-router-dom'
import { useAuthStore } from '../stores/authStore'
import type { UserRole } from '../stores/authStore'
// Roles de personal de la UMB (los que viven dentro de `/admin/*`), frente
// al estudiante, que vive fuera. La distinción gobierna la política de
// rechazo de abajo, y se comparte con el panel para que «cuenta de
// personal» signifique lo mismo en el guardia y en la interfaz.
import { isStaffRole } from '../constants/roles'

interface RoleGuardProps {
  /**
   * Roles admitidos en esta rama de rutas. La tupla `[UserRole,
   * ...UserRole[]]` en vez de `UserRole[]` es deliberada: obliga a
   * declarar al menos un rol. Un `roles={[]}` por descuido produciría
   * un guardia que rechaza a todo el mundo y solo se descubriría
   * navegando; así no compila.
   */
  roles: [UserRole, ...UserRole[]]
}

/**
 * Casa de cada rol — a dónde va alguien cuando aterriza donde no le
 * toca, y a dónde lo manda el login. Es `Record<UserRole, string>` a
 * propósito: añadir un rol a `UserRole` sin darle casa aquí rompe la
 * compilación, que es exactamente cuando queremos enterarnos.
 *
 * El revisor clínico no tiene panel de resumen: su casa ES la cola de
 * crisis. No hay nada que resumirle antes de atender.
 */
export const ROLE_HOME: Record<UserRole, string> = {
  admin: '/admin',
  clinical_reviewer: '/admin/safety-events',
  student: '/home',
}

/**
 * Casa de un rol, tolerante con lo desconocido. Se exporta para que el
 * login aterrice en el mismo sitio que redirige el guardia — una sola
 * fuente, para que dentro de seis meses no divergan.
 *
 * El `?? '/'` cubre un rol que el backend conozca y este build no: sin
 * él saldría `<Navigate to={undefined}>`, que revienta el router. Al
 * landing, que al menos es un sitio del que se puede salir.
 */
export function homeForRole(role: string | null | undefined): string {
  return ROLE_HOME[role as UserRole] ?? '/'
}

export default function RoleGuard({ roles }: RoleGuardProps) {
  const user = useAuthStore((s) => s.user)

  if (!user) {
    return <Navigate to="/" replace />
  }

  if (roles.includes(user.role)) {
    return <Outlet />
  }

  // Rechazo. Dos salidas distintas, y la diferencia importa:
  //
  //  - Personal (admin o revisor clínico) que cae en una ruta de
  //    estudiante: a SU casa. Ha llegado ahí por un enlace viejo o un
  //    marcador, no intentando colarse; un /403 sería un callejón sin
  //    salida y no protege nada que no proteja ya el backend.
  //  - Estudiante que cae en zona de personal: /403 siempre. Es una
  //    frontera de seguridad y debe ser ruidosa — un redirect silencioso
  //    a /home convertiría un intento de acceso indebido en algo
  //    indistinguible de un clic mal dado.
  //  - Revisor clínico que intenta entrar en /admin/config, /admin/logs
  //    o cualquier otra ruta de solo administrador: /403 también. Es
  //    personal, pero esto no es un enlace obsoleto: es la puerta de un
  //    módulo que la decisión del PO le niega (configuración, métricas,
  //    bitácora, acciones sobre cuentas). Mandarlo a su cola de crisis
  //    disimularía el límite; verlo nombrado le enseña dónde está.
  const isStaff = isStaffRole(user.role)
  const isStudentArea = roles.includes('student')
  if (isStaff && isStudentArea) {
    return <Navigate to={homeForRole(user.role)} replace />
  }
  return <Navigate to="/403" replace />
}
