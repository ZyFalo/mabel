import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import ToastContainer from '../Toast'
import SessionHeader from '../../chat/SessionHeader'
import { useToastStore } from '../../../stores/toastStore'

/**
 * Los avisos no tapan el botón SOS (DEF-01, cambio `pulido-del-estudiante`).
 *
 * Los avisos arrancaban a 64 px del borde (`--header-height`), y en el móvil la
 * cabecera de la conversación medía 105: el aviso rojo de un turno fallido se
 * pintaba encima del SOS justo cuando el estudiante más podía necesitarlo
 * (1 177 px² medidos a 390 y a 320 px). Ahora la cabecera publica su borde
 * inferior y los avisos empiezan debajo. Lo que se ve en un navegador lo mide
 * `e2e/aviso-sobre-sos.spec.ts`; aquí, el contrato entre las dos piezas.
 *
 * Y el icono (DEF-18): el aviso de error llevaba el glifo «✗» pegado a la «×»
 * de cerrar, dos aspas juntas. Ahora es un icono dibujado.
 */

vi.mock('react-router-dom', async () => {
  const real = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...real,
    useOutletContext: () => ({
      openCrisis: vi.fn(),
      openCrisisAuto: vi.fn(),
      openSettings: vi.fn(),
    }),
  }
})

const VARIABLE = '--borde-cabecera-de-pagina'

const CABECERA = {
  modo: 'chat' as const,
  titulo: 'Lo de mi mamá',
  sesionTerminada: false,
  mostrarEstado: true,
  estadoLlm: 'warm' as const,
  compacto: true,
  vozDisponible: true,
  onCambiarModo: vi.fn(),
  onFinalizar: vi.fn(),
  checkin: { payload: null, completedAt: null, startedAt: null, sessionId: 's1' },
}

afterEach(() => {
  document.documentElement.style.removeProperty(VARIABLE)
  act(() => useToastStore.setState({ toasts: [] }))
  vi.useRealTimers()
})

describe('Los avisos empiezan bajo la cabecera de la página', () => {
  it('el contenedor de avisos arranca bajo el borde que publica la cabecera', () => {
    render(<ToastContainer />)
    const contenedor = screen.getByRole('status')
    // El mayor de los dos: la altura de cabecera de siempre (lo que ven el
    // panel e Inicio, sin cabecera publicada) y el borde real.
    expect(contenedor.style.top).toContain(`var(${VARIABLE}`)
    expect(contenedor.style.top).toContain('var(--header-height)')
  })

  it('la cabecera de la conversación publica su borde inferior', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 61,
      left: 0,
      right: 390,
      width: 390,
      height: 61,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)
    render(
      <MemoryRouter>
        <SessionHeader {...CABECERA} />
      </MemoryRouter>,
    )
    expect(document.documentElement.style.getPropertyValue(VARIABLE)).toBe('61px')
  })

  it('y lo retira al desmontarse: si no, los avisos de Inicio quedarían bajos para siempre', () => {
    const { unmount } = render(
      <MemoryRouter>
        <SessionHeader {...CABECERA} />
      </MemoryRouter>,
    )
    expect(document.documentElement.style.getPropertyValue(VARIABLE)).not.toBe('')
    unmount()
    expect(document.documentElement.style.getPropertyValue(VARIABLE)).toBe('')
  })
})

describe('Los avisos llevan iconos dibujados', () => {
  it('el aviso de error no lleva el glifo «✗» junto a la «×» de cerrar', () => {
    // El aviso se retira solo a los 5 s: con el reloj falso no se retira
    // fuera de la prueba.
    vi.useFakeTimers()
    render(<ToastContainer />)
    act(() => useToastStore.getState().addToast({ type: 'error', message: 'Algo falló' }))
    const aviso = screen.getByText('Algo falló').parentElement as HTMLElement
    expect(aviso.textContent).not.toContain('✗')
    expect(aviso.textContent).not.toContain('×')
    // Dos dibujos: el del tipo de aviso y el de cerrar.
    expect(aviso.querySelectorAll('svg').length).toBe(2)
    expect(screen.getByRole('button', { name: 'Cerrar aviso' })).toBeInTheDocument()
  })
})
