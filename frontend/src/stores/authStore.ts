import { create } from 'zustand'
import type { Rol } from '../api/tipos'
import {
  borrarBorradorAjeno,
  purgarCachesDeLaApi,
  soltarLaCuenta,
} from '../utils/sesionEnElDispositivo'
import { usePreferencesStore } from './preferencesStore'

/**
 * Los roles del sistema. Desde el 2026-11-03 la unión sale del contrato de la
 * API (`api/tipos.ts`), que el servidor declara con el CHECK `chk_users_role`
 * de la tabla `users` (backend, migración 014): ya no se escribe dos veces. El
 * backend decide qué roles existen; este archivo, cuáles reconoce el
 * navegador, y `ROLES_RECONOCIDOS` obliga a nombrarlos todos.
 *
 * Si alguien añade un rol en el backend y no lo añade aquí, el usuario
 * con ese rol NO ve un error: `isValidUser()` da su sesión por corrupta,
 * borra el localStorage y lo expulsa al landing en cada recarga, sin
 * mensaje, sin registro, sin pista de por qué. Es un fallo silencioso y
 * caro de diagnosticar — por eso la lista vive en un solo sitio y todo
 * lo demás (ROLE_HOME en RoleGuard, la navegación del panel) se teclea
 * contra este tipo para que el compilador obligue a completarla.
 *
 * `clinical_reviewer` = personal de bienestar de la UMB (psicólogos y
 * orientadores). Ve el módulo de crisis y la ficha del estudiante, nada
 * más: no es un administrador con menos botones, es otro oficio.
 */
export type UserRole = Rol

// Un rol nuevo en el contrato que no esté aquí rompe `tsc` (`satisfies`): sin eso,
// quien lo tuviera quedaría expulsado al landing en cada recarga (`isValidUser`).
const ROLES_RECONOCIDOS = {
  student: true,
  admin: true,
  clinical_reviewer: true,
} satisfies Record<UserRole, true>

const VALID_ROLES = Object.keys(ROLES_RECONOCIDOS) as readonly UserRole[]

export interface User {
  id: string
  email: string
  display_name: string | null
  role: UserRole
}

interface AuthState {
  token: string | null
  user: User | null
  isAuthenticated: boolean
  login: (token: string, user: User) => void
  /**
   * Refresca los datos del usuario SIN tocar el token ni la sesión.
   *
   * Existe para cuando el propio estudiante cambia algo suyo —hoy su
   * nombre, desde Ajustes—. Reusar `login` obligaría a pasar el token
   * otra vez solo para actualizar un campo, y cualquier descuido ahí
   * cierra la sesión.
   *
   * Persiste igual que `login`: el nombre se lee de `localStorage` al
   * arrancar, así que sin escribirlo volvería al anterior en la siguiente
   * recarga.
   */
  setUser: (user: User) => void
  logout: () => void
  initialize: () => void
  /**
   * Sustituye el token SIN tocar el usuario.
   *
   * La usa el cambio de contraseña (SEG-07, 2026-10-17): el servidor cierra
   * todas las sesiones de la cuenta, también la del token con que se pidió, y
   * devuelve uno nuevo para este dispositivo. `login` volvería a escribir el
   * usuario, y aquí solo cambia la llave.
   *
   * Se escribe en `localStorage`, que es de donde lo leen en cada petición
   * `api/client.ts`, `chatStore` y `useLlmPrewarm`: con eso basta para todas
   * las pestañas del dispositivo.
   */
  setToken: (token: string) => void
}

interface SnapshotFromStorage {
  token: string | null
  user: User | null
  isAuthenticated: boolean
}

/**
 * Type-narrow an unknown value into a `User` if it matches the expected
 * shape. We don't trust localStorage blindly: a previous build with a
 * different schema, a browser extension, or an aborted migration can
 * leave a parseable-but-malformed payload (`'{}'`, `'{"id":null}'`).
 * Accepting it would give us `isAuthenticated:true` with a broken user —
 * the app then crashes on the first call that reads `user.role` or
 * `user.id`, leaving the student in a half-logged-in state with no clear
 * recovery.
 *
 * Ojo con la asimetría: esto solo corre al hidratar desde localStorage,
 * no en `login()`, que confía en la respuesta del backend. Un rol
 * desconocido recién añadido en el servidor sobreviviría a la sesión en
 * memoria y se caería en la siguiente recarga — comportamiento actual,
 * no regresión, pero es la otra cara del contrato descrito en `UserRole`.
 */
function isValidUser(value: unknown): value is User {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  if (typeof v.id !== 'string' || v.id.length === 0) return false
  if (typeof v.email !== 'string' || v.email.length === 0) return false
  if (typeof v.role !== 'string' || !VALID_ROLES.includes(v.role as UserRole)) return false
  // display_name is nullable in the type, so we allow null or string
  if (v.display_name != null && typeof v.display_name !== 'string') return false
  return true
}

/**
 * Read auth state from localStorage synchronously. Critical that this runs
 * during the Zustand factory (before the first React render) — otherwise
 * `isAuthenticated` is briefly false on reload, ProtectedRoute redirects
 * to /login, then once initialize() hydrates auth, PublicRoute on /login
 * bounces the user to /home. Net effect: every reload of a protected
 * page is silently redirected to /home.
 */
function readSnapshotFromStorage(): SnapshotFromStorage {
  if (typeof window === 'undefined') {
    return { token: null, user: null, isAuthenticated: false }
  }
  // Defensive: localStorage access can throw in some test/sandbox envs
  // (Safari ITP, disabled storage, polyfill gaps). Wrap the whole thing.
  let token: string | null
  let userStr: string | null
  try {
    token = localStorage.getItem('mabel_token')
    userStr = localStorage.getItem('mabel_user')
  } catch {
    return { token: null, user: null, isAuthenticated: false }
  }
  if (!token || !userStr) {
    return { token: null, user: null, isAuthenticated: false }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(userStr)
  } catch {
    // Corrupted JSON: clear and start fresh
    try {
      localStorage.removeItem('mabel_token')
      localStorage.removeItem('mabel_user')
    } catch {
      /* ignore */
    }
    return { token: null, user: null, isAuthenticated: false }
  }
  if (!isValidUser(parsed)) {
    // Schema mismatch: the stored object parsed but lacks required fields
    // (id/email/role) or has wrong types. Clear and force re-login rather
    // than expose a half-logged-in state.
    try {
      localStorage.removeItem('mabel_token')
      localStorage.removeItem('mabel_user')
    } catch {
      /* ignore */
    }
    return { token: null, user: null, isAuthenticated: false }
  }
  return { token, user: parsed, isAuthenticated: true }
}

export const useAuthStore = create<AuthState>((set) => ({
  ...readSnapshotFromStorage(),

  login: (token, user) => {
    // Lo que el navegador guardó de la sesión anterior no pasa a esta cuenta:
    // el historial en la caché del service worker (aunque quien estaba antes
    // no cerrara su sesión) y el borrador de otra cuenta. Primero, antes de
    // pedir nada con la cuenta nueva.
    void purgarCachesDeLaApi()
    borrarBorradorAjeno(user.id)
    // Tampoco sus preferencias, ni el modo de releer sin red: se cargan con la cuenta nueva
    // (2026-12-07).
    usePreferencesStore.getState().clear()
    localStorage.setItem('mabel_token', token)
    localStorage.setItem('mabel_user', JSON.stringify(user))
    set({ token, user, isAuthenticated: true })
  },

  setUser: (user) => {
    localStorage.setItem('mabel_user', JSON.stringify(user))
    set({ user })
  },

  logout: () => {
    // El borrador NO se borra: el aviso de sesión caducada pasa por aquí antes
    // de que la misma persona vuelva a entrar, y es justo para ella.
    void purgarCachesDeLaApi()
    soltarLaCuenta()
    usePreferencesStore.getState().clear()
    localStorage.removeItem('mabel_token')
    localStorage.removeItem('mabel_user')
    set({ token: null, user: null, isAuthenticated: false })
  },

  /**
   * Re-read localStorage and update the store. After the factory-level
   * hydration this is mostly a no-op, but kept for the App.tsx call site
   * and for explicit re-sync scenarios (multi-tab login, OAuth callback,
   * tests).
   */
  initialize: () => {
    set(readSnapshotFromStorage())
  },

  setToken: (token) => {
    localStorage.setItem('mabel_token', token)
    set({ token })
  },
}))
