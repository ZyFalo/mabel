import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * ErrorBoundary — la red que impide que un fallo de renderizado deje la
 * aplicación entera en blanco.
 *
 * Por qué existe, con el caso que lo motivó: el 2026-09-14, en el QA,
 * bastó **una sola tecla** en el filtro por actor de la bitácora para que
 * desapareciera todo, barra lateral incluida, sin más salida que recargar
 * el navegador. La cadena era esta:
 *
 *   1. El campo manda lo tecleado como `actor_id`, que el backend tipa
 *      como UUID → 422.
 *   2. FastAPI responde el 422 con `detail` como ARRAY de objetos, no como
 *      texto; el frontend lo tenía tipado `string` y lo metía tal cual en
 *      un nodo de texto.
 *   3. React lanza «Objects are not valid as a React child».
 *   4. Sin barrera, React desmonta el árbol entero. Pantalla blanca.
 *
 * Los pasos 1 y 2 se arreglan en su sitio (`formatApiError` en
 * `utils/apiError.ts`), pero eso solo cubre los fallos que ya conocemos.
 * Esta barrera es para los que no: en una herramienta donde alguien busca
 * a un estudiante en riesgo, el peor resultado posible es una pantalla
 * muda.
 *
 * `resetKey` es lo que separa esto de un cartel de error permanente: al
 * cambiar (en la práctica, al navegar a otra ruta) la barrera se limpia
 * sola. Sin eso, quien tropieza con un fallo en una pantalla queda
 * atrapado ahí aunque el resto de la aplicación funcione perfectamente.
 */

interface ErrorBoundaryProps {
  children: ReactNode
  /** Al cambiar este valor, la barrera se rearma y vuelve a intentar pintar. */
  resetKey?: string
}

interface ErrorBoundaryState {
  error: Error | null
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidUpdate(prev: ErrorBoundaryProps) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // A la consola en crudo: es lo único que queda para diagnosticar,
    // porque el árbol que falló ya no está en pantalla. No se envía a
    // ningún servicio externo — el proyecto no tiene telemetría y un
    // mensaje de error de esta aplicación puede arrastrar datos de salud
    // mental en el stack.
    console.error('[ErrorBoundary]', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: 'var(--ink-50)',
          fontFamily: 'var(--font-sans)',
        }}
      >
        <div style={{ maxWidth: 440, textAlign: 'center' }}>
          <h1
            style={{
              fontSize: 'var(--text-2xl)',
              fontWeight: 700,
              color: 'var(--ink-900)',
              margin: '0 0 8px',
            }}
          >
            Algo se rompió en esta pantalla
          </h1>
          <p
            style={{
              fontSize: 'var(--text-md)',
              color: 'var(--ink-600)',
              lineHeight: 1.5,
              margin: '0 0 20px',
            }}
          >
            No es culpa tuya y no se perdió nada de lo que ya estaba guardado. Puedes volver a
            intentarlo; si vuelve a pasar, avísale a quien administra Mabel.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              style={{
                padding: '10px 18px',
                borderRadius: 'var(--r-sm)',
                border: 'none',
                background: 'var(--mabel-600)',
                color: '#fff',
                fontSize: 'var(--text-sm)',
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '10px 18px',
                borderRadius: 'var(--r-sm)',
                border: '1px solid var(--ink-200)',
                background: '#fff',
                color: 'var(--ink-700)',
                fontSize: 'var(--text-sm)',
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              Recargar la página
            </button>
          </div>
        </div>
      </div>
    )
  }
}
