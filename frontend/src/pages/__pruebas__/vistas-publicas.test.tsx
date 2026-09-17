import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act } from '@testing-library/react'
import { renderEnRuta, violacionesDeAccesibilidad } from '../../test/render'
import Landing from '../Landing'
import Login from '../Login'
import Register from '../Register'
import ForgotPassword from '../ForgotPassword'
import ResetPassword from '../ResetPassword'
import AccessDenied from '../AccessDenied'

/**
 * Las pantallas que un estudiante ve ANTES de entrar.
 *
 * Importan más de lo que su tamaño sugiere: son la primera impresión y
 * el punto donde alguien decide si esto le merece confianza para hablar
 * de su salud mental. El 2026-09-15 acumulaban 47 fallos de
 * accesibilidad entre las cuatro medidas —todas por el mismo motivo: el
 * armazón `AuthShell` no declaraba ningún landmark—, y nadie se habría
 * enterado si no se llega a medir a mano. Estas pruebas existen para que
 * no haga falta volver a acordarse.
 */

// `get` devuelve un enlace válido para que «Restablecer contraseña»
// llegue a su formulario. Sin esto se queda en la pantalla de carga —
// que es un estado legítimo, pero no el que hay que comprobar aquí: esa
// pantalla se prueba aparte, en `estados-de-carga.test.tsx`.
vi.mock('../../api/client', () => ({
  default: {
    post: vi.fn(() => Promise.resolve({ data: {} })),
    get: vi.fn(() => Promise.resolve({ data: { valid: true } })),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

const VISTAS = [
  { nombre: 'Portada', Componente: Landing, ruta: '/' },
  { nombre: 'Inicio de sesión', Componente: Login, ruta: '/login' },
  { nombre: 'Registro', Componente: Register, ruta: '/register' },
  { nombre: 'Recuperar contraseña', Componente: ForgotPassword, ruta: '/forgot-password' },
  {
    nombre: 'Restablecer contraseña',
    Componente: ResetPassword,
    ruta: '/reset-password/abc123',
    patron: '/reset-password/:token',
  },
  { nombre: 'Acceso denegado', Componente: AccessDenied, ruta: '/403' },
]

/** Deja que se resuelvan los efectos que piden datos al montar. */
const esperarRender = () =>
  act(async () => {
    await Promise.resolve()
  })

describe('Vistas públicas', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  describe.each(VISTAS)('$nombre', ({ Componente, ruta, patron }) => {
    it('no tiene violaciones de accesibilidad', async () => {
      const { container } = renderEnRuta(<Componente />, { ruta, patron })
      await esperarRender()
      const v = await violacionesDeAccesibilidad(container)
      expect(v, `\n${v.join('\n')}\n`).toEqual([])
    })

    it('tiene exactamente un encabezado de primer nivel', async () => {
      const { container } = renderEnRuta(<Componente />, { ruta, patron })
      await esperarRender()
      const h1 = container.querySelectorAll('h1')
      expect(
        h1.length,
        `se esperaba 1 <h1>, hay ${h1.length}: ${[...h1].map((h) => h.textContent).join(' / ')}`,
      ).toBe(1)
    })

    it('el encabezado de primer nivel se ve también en móvil', async () => {
      // Vivía en la columna de marca, que es `hidden md:flex`: por debajo de
      // 768 px no se pinta y la pantalla se quedaba sin `<h1>`, empezando en
      // `<h2>`. jsdom no aplica breakpoints, así que esta prueba no podía
      // verlo midiendo visibilidad; lo que sí puede comprobar es DÓNDE está:
      // dentro de `<main>`, que se pinta a cualquier ancho, y no dentro del
      // `<aside>` que desaparece.
      const { container } = renderEnRuta(<Componente />, { ruta, patron })
      await esperarRender()
      const h1 = container.querySelector('h1')
      expect(h1, 'no hay encabezado de primer nivel').not.toBeNull()
      expect(
        h1!.closest('main'),
        `el <h1> («${h1!.textContent?.trim()}») vive fuera de <main>: en móvil no se pinta`,
      ).not.toBeNull()
      expect(h1!.closest('aside'), 'el <h1> vive en la columna que se oculta en móvil').toBeNull()
    })

    it('no salta niveles de encabezado', async () => {
      const { container } = renderEnRuta(<Componente />, { ruta, patron })
      await esperarRender()
      const niveles = [...container.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) =>
        Number(h.tagName[1]),
      )
      niveles.forEach((nivel, i) => {
        if (i === 0) return
        expect(
          nivel - niveles[i - 1],
          `salto de h${niveles[i - 1]} a h${nivel}: quien navega por encabezados pierde el hilo`,
        ).toBeLessThanOrEqual(1)
      })
    })
  })
})
