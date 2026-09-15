import { describe, it, expect } from 'vitest'

describe('infraestructura de pruebas', () => {
  it('corre en un DOM', () => {
    document.body.innerHTML = '<h1>Mabel</h1>'
    expect(document.querySelector('h1')?.textContent).toBe('Mabel')
  })

  it('tiene los sustitutos que la aplicación da por hechos', () => {
    expect(window.matchMedia('(min-width: 768px)').matches).toBe(false)
    expect(window.speechSynthesis).toBeDefined()
    expect(globalThis.ResizeObserver).toBeDefined()
  })
})
