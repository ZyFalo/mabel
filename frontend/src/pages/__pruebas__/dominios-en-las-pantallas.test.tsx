import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderEnRuta } from '../../test/render'
import apiClient from '../../api/client'
import { INSTITUCION } from '../../constants/institucion'
import { useInstitucionStore } from '../../stores/institucionStore'
import Landing from '../Landing'
import Login from '../Login'
import Register from '../Register'
import ForgotPassword from '../ForgotPassword'

/**
 * Las pantallas de entrada piden el correo que el servidor acepta (cambio
 * `institucion-en-un-sitio`, segunda fase, 2026-11-02).
 *
 * Qué protege. Hasta este cambio el dominio estaba escrito en
 * `constants/auth.ts`, UNO solo, como espejo de `INSTITUTIONAL_EMAIL_DOMAINS`.
 * Esa variable existe para cambiar por despliegue (D-24) y puede llevar más de
 * un dominio: con el espejo fijo, el registro rechazaba en pantalla un correo
 * que el servidor sí admite, y la portada y el error decían un solo dominio.
 * Ahora las cuatro pantallas (portada, inicio de sesión, recuperación y
 * registro) usan `useCorreoInstitucional`, que parte de los dominios del
 * archivo de la institución y adopta los de `GET /system-config/institution`.
 *
 * Lo que se vigila: que con dos dominios de la API el registro admita el
 * segundo y nombre los dos; que el ejemplo sea del primero; que una API que no
 * contesta deje el del archivo (nadie espera por ella ni ve un error); y que un
 * correo con mayúsculas o espacios alrededor, que el envío ya normaliza y el
 * servidor admite, no se rechace en pantalla.
 */

vi.mock('../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

const DOMINIO_DEL_ARCHIVO = INSTITUCION.dominiosDeCorreo[0]

const esperar = () =>
  act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })

function laApiDa(dominios: unknown) {
  vi.mocked(apiClient.get).mockImplementation(((url: string) =>
    url === '/system-config/institution'
      ? Promise.resolve({ data: { email_domains: dominios } })
      : Promise.resolve({ data: {} })) as never)
}

beforeEach(() => {
  localStorage.clear()
  // El almacén es de módulo: cada prueba empieza como una visita nueva.
  useInstitucionStore.setState({
    dominiosDeCorreo: [...INSTITUCION.dominiosDeCorreo],
    estado: 'sin_cargar',
  })
})

function escribirRegistro(correo: string) {
  const campo = (id: string) => document.getElementById(id) as HTMLInputElement
  fireEvent.change(campo('alta-nombre'), { target: { value: 'Ana Pérez' } })
  fireEvent.change(campo('alta-correo'), { target: { value: correo } })
  fireEvent.change(campo('alta-contrasena'), { target: { value: 'Mabel2026!' } })
  fireEvent.change(campo('alta-confirmar'), { target: { value: 'Mabel2026!' } })
  fireEvent.submit(document.querySelector('form') as HTMLFormElement)
}

describe('con dos dominios que da el servidor', () => {
  beforeEach(() => laApiDa(['a.edu.co', 'b.edu.co']))

  it('el registro nombra los dos y admite el segundo', async () => {
    renderEnRuta(<Register />, { ruta: '/register' })
    await esperar()
    expect(screen.getByText('@a.edu.co o @b.edu.co')).toBeInTheDocument()
    expect(document.querySelector('input[type="email"]')).toHaveAttribute(
      'placeholder',
      'tu.nombre@a.edu.co',
    )

    escribirRegistro('ana@b.edu.co')
    await esperar()
    expect(apiClient.post).toHaveBeenCalledWith(
      '/auth/register',
      expect.objectContaining({ email: 'ana@b.edu.co' }),
    )
  })

  it('el registro rechaza lo que ninguno de los dos es, y nombra los dos', async () => {
    renderEnRuta(<Register />, { ruta: '/register' })
    await esperar()
    escribirRegistro('ana@c.edu.co')
    await esperar()
    expect(
      screen.getByText('Usa tu correo institucional @a.edu.co o @b.edu.co'),
    ).toBeInTheDocument()
    expect(apiClient.post).not.toHaveBeenCalled()
  })

  it('el registro no deja pasar un dominio que solo contiene a uno de los dos', async () => {
    renderEnRuta(<Register />, { ruta: '/register' })
    await esperar()
    escribirRegistro('ana@a.edu.co.evil.com')
    await esperar()
    expect(
      screen.getByText('Usa tu correo institucional @a.edu.co o @b.edu.co'),
    ).toBeInTheDocument()
    expect(apiClient.post).not.toHaveBeenCalled()
  })

  it('la portada nombra los dos en el primer paso', async () => {
    renderEnRuta(<Landing />, { ruta: '/' })
    await esperar()
    expect(
      screen.getByText('Crea tu cuenta con tu correo @a.edu.co o @b.edu.co.'),
    ).toBeInTheDocument()
  })

  it.each([
    ['el inicio de sesión', Login, '/login'],
    ['la recuperación de la contraseña', ForgotPassword, '/forgot-password'],
  ])('%s propone un ejemplo del primer dominio', async (_nombre, Componente, ruta) => {
    renderEnRuta(<Componente />, { ruta })
    await esperar()
    expect(document.querySelector('input[type="email"]')).toHaveAttribute(
      'placeholder',
      'tu.nombre@a.edu.co',
    )
  })

  it('los pide una sola vez aunque se abran varias pantallas', async () => {
    const primera = renderEnRuta(<Login />, { ruta: '/login' })
    await esperar()
    primera.unmount()
    renderEnRuta(<Register />, { ruta: '/register' })
    await esperar()
    const llamadas = vi
      .mocked(apiClient.get)
      .mock.calls.filter(([url]) => url === '/system-config/institution')
    expect(llamadas).toHaveLength(1)
  })
})

describe('con el dominio del archivo', () => {
  it('si la API no contesta, el registro sigue pidiendo el del archivo y no muestra ningún error', async () => {
    vi.mocked(apiClient.get).mockImplementation((() =>
      Promise.reject(new Error('sin red'))) as never)
    renderEnRuta(<Register />, { ruta: '/register' })
    await esperar()
    expect(screen.getByText(`@${DOMINIO_DEL_ARCHIVO}`)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    escribirRegistro(`ana@${DOMINIO_DEL_ARCHIVO}`)
    await esperar()
    expect(apiClient.post).toHaveBeenCalled()
  })

  it('una respuesta que no es una lista de textos se ignora', async () => {
    laApiDa('academia.otra.edu.co')
    renderEnRuta(<Register />, { ruta: '/register' })
    await esperar()
    expect(screen.getByText(`@${DOMINIO_DEL_ARCHIVO}`)).toBeInTheDocument()
  })

  it('un correo con mayúsculas o con espacios alrededor se admite, como lo normaliza el envío', async () => {
    laApiDa([DOMINIO_DEL_ARCHIVO])
    renderEnRuta(<Register />, { ruta: '/register' })
    await esperar()
    escribirRegistro(`  Ana.Perez@${DOMINIO_DEL_ARCHIVO.toUpperCase()} `)
    await esperar()
    expect(apiClient.post).toHaveBeenCalledWith(
      '/auth/register',
      expect.objectContaining({ email: `ana.perez@${DOMINIO_DEL_ARCHIVO}` }),
    )
  })
})
