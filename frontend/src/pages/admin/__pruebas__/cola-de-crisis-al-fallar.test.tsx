import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import SafetyEvents from '../SafetyEvents'
import apiClient from '../../../api/client'
import { useAuthStore } from '../../../stores/authStore'

/**
 * Cuando la cola de crisis no carga, NO dice que nadie esté en riesgo.
 *
 * Qué protege, y por qué esta prueba existe aparte. El 2026-09-21 se arregló
 * en `DataTable` el defecto de confundir «falló» con «no hay nada»: las
 * cuatro páginas de listado hacen `rows={data?.items ?? []}`, así que tras un
 * error la tabla pintaba su mensaje de vacío debajo del banner rojo.
 *
 * Pero esta pantalla tiene DOS vistas, y la de por defecto —«Por sesión»— no
 * usa `DataTable`: agrupa los eventos en tarjetas propias. El arreglo se hizo
 * en el componente de tabla y esta rama se quedó fuera, así que el defecto
 * sobrevivió justo en el sitio donde más daño hace. Lo encontró un review, no
 * las pruebas: las de `DataTable` pasaban en verde mientras la vista real
 * seguía rota.
 *
 * Lo que estaba en juego: quien abre esta cola es personal de bienestar de la
 * universidad. Durante una caída del servidor leía «Ninguna señal de riesgo
 * por ahora — Mabel no ha detectado nada preocupante en las conversaciones» y
 * podía cerrar la pestaña tranquilo mientras había eventos sin revisar.
 */

vi.mock('../../../api/client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

const pedir = vi.mocked(apiClient.get)

/** Las frases que la pantalla NO puede decir cuando no ha podido preguntar. */
const AFIRMACIONES_PROHIBIDAS = [
  /Ninguna señal de riesgo por ahora/i,
  /no ha detectado nada preocupante/i,
  /No hay eventos que coincidan con los filtros/i,
]

function montar() {
  render(
    <MemoryRouter>
      <SafetyEvents />
    </MemoryRouter>,
  )
}

describe('Cola de crisis · vista por sesión', () => {
  // La vista por sesión es la de revisión clínica, que es quien lee esta cola
  // para atender (cambio `eventos-sueltos`: el administrador ve la lista, que
  // es una `DataTable` con su propia guarda).
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({
      token: 'token-de-prueba',
      isAuthenticated: true,
      user: {
        id: 'r-1',
        email: 'revision@academia.umb.edu.co',
        display_name: 'Revisión',
        role: 'clinical_reviewer',
      },
    })
  })
  afterEach(() => {
    cleanup()
    useAuthStore.setState({ token: null, isAuthenticated: false, user: null })
  })

  describe('cuando la consulta falla', () => {
    beforeEach(() => {
      pedir.mockRejectedValue(new Error('servidor caído'))
    })

    it('NO afirma que no haya nadie en riesgo', async () => {
      montar()
      await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())

      for (const frase of AFIRMACIONES_PROHIBIDAS) {
        expect(
          screen.queryByText(frase),
          `la cola afirmó «${frase.source}» cuando en realidad no pudo preguntar`,
        ).not.toBeInTheDocument()
      }
    })

    it('sí explica qué pasó, y ofrece reintentar', async () => {
      montar()
      const aviso = await screen.findByRole('alert')
      expect(aviso).toHaveTextContent(/no se pudo cargar/i)
      expect(screen.getByRole('button', { name: /reintentar/i })).toBeInTheDocument()
    })
  })

  describe('cuando la consulta va bien y no hay eventos', () => {
    beforeEach(() => {
      pedir.mockResolvedValue({ data: { items: [], total: 0, page: 1, page_size: 100 } })
    })

    it('SÍ dice que no hay nadie en riesgo, porque eso sí lo sabe', async () => {
      // La otra mitad del contrato: callar siempre sería igual de inútil.
      // La pantalla puede afirmarlo cuando el servidor se lo confirmó.
      montar()
      expect(await screen.findByText(/Ninguna señal de riesgo por ahora/i)).toBeInTheDocument()
    })

    it('y no pinta ningún banner de error', async () => {
      montar()
      await screen.findByText(/Ninguna señal de riesgo por ahora/i)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })
})
