import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

import AvisoDeDesplazamiento from '../AvisoDeDesplazamiento'

/**
 * «Hay más columnas a la derecha».
 *
 * Qué protege. A 768 px la tabla de Usuarios esconde 349 px y la de
 * Bitácora 113. Las columnas se ALCANZAN —el contenedor desplaza con rueda,
 * dedo y teclado, y está medido— pero nada lo dice, así que quien mira ve
 * una tabla que parece completa y se pierde «Sesiones», «Estado» y la IP.
 *
 * Lo que estas pruebas fijan es cuándo NO debe aparecer: un aviso que se
 * queda puesto después de llegar al final es peor que no tenerlo, porque
 * deja de significar algo.
 */
describe('AvisoDeDesplazamiento', () => {
  afterEach(() => cleanup())

  it('avisa cuando quedan columnas fuera', () => {
    render(<AvisoDeDesplazamiento ocultos={349} alFinal={false} />)
    expect(screen.getByText(/más columnas a la derecha/i)).toBeInTheDocument()
  })

  it('NO aparece si la tabla cabe entera', () => {
    // Reportes y Configuración caben a 768: ahí el aviso sería mentira.
    render(<AvisoDeDesplazamiento ocultos={0} alFinal={false} />)
    expect(screen.queryByText(/más columnas/i)).not.toBeInTheDocument()
  })

  it('desaparece al llegar al final', () => {
    // A partir de ahí ya no hay nada que anunciar, y un aviso que se queda
    // puesto deja de significar algo.
    render(<AvisoDeDesplazamiento ocultos={349} alFinal />)
    expect(screen.queryByText(/más columnas/i)).not.toBeInTheDocument()
  })

  it('no interrumpe al lector de pantalla', () => {
    // Quien usa un lector navega la tabla por celdas, no desplazando: el
    // caption y los scope ya le dicen qué columnas hay. Anunciarle esto
    // sería ruido sobre algo que a él no le pasa.
    render(<AvisoDeDesplazamiento ocultos={200} alFinal={false} />)
    const aviso = screen.getByText(/más columnas/i)
    expect(aviso).not.toHaveAttribute('aria-live')
    expect(aviso.getAttribute('role')).not.toBe('alert')
  })
})
