import { describe, it, expect } from 'vitest'

// `?raw` trae el archivo como texto, como en `tokens-de-color.test.ts`: sin
// meter los tipos de Node en el `tsconfig` de la aplicación.
import vocabulariosDelBackend from '../../../../backend/app/schemas/vocabularios.py?raw'
import { STAFF_ROLES, isStaffRole } from '../roles'

/**
 * `STAFF_ROLES` es la fuente única de qué cuenta es de personal, como promete
 * `CLAUDE.md` (cambio `limpieza-previa`, 2026-09-26). Hasta entonces nadie la
 * importaba y `isStaffRole` repetía el literal: añadir un rol de personal a la
 * lista no lo habría reconocido la guarda de rutas, el listado ni los diálogos.
 */
describe('Roles de personal', () => {
  it('reconoce como personal cada rol de STAFF_ROLES', () => {
    for (const rol of STAFF_ROLES) {
      expect(isStaffRole(rol), rol).toBe(true)
    }
  })

  it('no toma por personal al estudiante, al sistema ni a lo desconocido', () => {
    for (const rol of ['student', 'system', 'administrador', 'ADMIN', '', null, undefined]) {
      expect(isStaffRole(rol), String(rol)).toBe(false)
    }
  })

  it('sale de la lista: un rol que se añada a STAFF_ROLES queda reconocido sin tocar nada más', () => {
    // La tupla es de solo lectura para TypeScript, pero en ejecución es un
    // array corriente: se le añade un rol y se le quita al terminar.
    const lista = STAFF_ROLES as unknown as string[]
    lista.push('rol_de_prueba')
    try {
      expect(isStaffRole('rol_de_prueba')).toBe(true)
    } finally {
      lista.pop()
    }
    expect([...STAFF_ROLES]).toEqual(['admin', 'clinical_reviewer'])
  })

  // Desde el 2026-11-03 (cambio `archivos-grandes`) el backend declara el personal una sola
  // vez, en `app/schemas/vocabularios.py` (`RolDelPersonal`); las acciones del panel sobre una cuenta lo leen de allí.
  it('coincide con el vocabulario del backend: si divergen, el panel ofrece un botón que el servidor rechaza', () => {
    const declaracion = vocabulariosDelBackend.match(/^RolDelPersonal = Literal\[([^\]]*)\]/m)
    expect(declaracion, 'no se encontró `RolDelPersonal` en vocabularios.py').not.toBeNull()
    const delBackend = [...declaracion![1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort()
    expect([...STAFF_ROLES].sort()).toEqual(delBackend)
  })
})
